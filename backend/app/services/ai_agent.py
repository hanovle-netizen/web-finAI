import json
import logging
import re
from datetime import date, datetime, timedelta, timezone
from datetime import time as time_
from difflib import get_close_matches
from typing import Any

from openai import OpenAI
from sqlmodel import Session, select

from app.core.config import settings
from app.models.models import Category, ChatMessage, Ledger, Note, Project, RecurringPlan, RecurringTask, Transaction, User
from app.schemas.schemas import ChatAction, ChatResponse
from app.services import agent_actions
from app.services.agent_log import RunLog, over_daily_limit
from app.services.agent_read_tools import READ_HANDLERS, READ_TOOL_SCHEMAS
from app.services.chat_images import delete_chat_images, save_chat_images
from app.services.stats_service import build_budget_holes, build_summary, current_period

logger = logging.getLogger(__name__)

_client: OpenAI | None = None


def get_client() -> OpenAI:
    global _client
    if _client is None:
        _client = OpenAI(api_key=settings.kimi_api_key, base_url=settings.kimi_base_url, max_retries=2)
    return _client


# Mirrors mobile/lib/category_icons.dart's categoryIconGlyphs keys — keep in sync so an
# icon the model picks always resolves to a real glyph in the app instead of the fallback.
CATEGORY_ICON_KEYS = [
    "shopping_cart", "cafe", "car", "home", "health", "clothing", "gaming", "subscriptions",
    "books", "bad_habits", "receipt", "fastfood", "travel", "gift", "work", "freelance",
    "money", "bank", "pets", "repair", "beauty", "education", "sports", "entertainment", "internet",
    "phone", "utilities", "insurance", "taxes", "kids", "charity", "investment", "savings",
    "fuel", "public_transport", "bonus", "electronics", "furniture", "debt", "refund", "other",
]

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "cannot_process",
            "description": (
                "Вызови это, когда в сообщении/фото нет реального сигнала ни для какого действия — "
                "не только про деньги, но и про заметки/задачи/бюджет/что угодно ещё: фото — не чек "
                "(посторонний предмет, скриншот, случайный кадр), или текст не содержит ни суммы, ни "
                "ясной правки последней операции, ни новой заметки/задачи, ни понятного вопроса. "
                "ВАЖНО: используй это и тогда, когда сообщение просто ни к чему конкретному не "
                "относится (короткая реплика, эмоция, 'ок', смайлик и т.п.) — в этом случае НЕ повторяй "
                "тот инструмент, который вызывал в прошлом сообщении, только потому что он недавно был "
                "в контексте: раз сигнала нет, значит не сделано ничего, а не то же самое действие ещё раз. "
                "НЕ выдумывай сумму/категорию/заметку просто чтобы вызвать какой-то инструмент — если "
                "сигнала нет, честно вызови cannot_process с кратким объяснением, что именно неясно."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "reason": {"type": "string", "description": "Коротко, что именно неясно, по-русски"},
                },
                "required": ["reason"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_category",
            "description": (
                "Создать новую категорию трат или доходов. Вызывай ТОЛЬКО если среди существующих категорий "
                "(перечислены в category_name у других инструментов) действительно нет подходящей — "
                "не создавай категорию, дублирующую уже существующую по смыслу под другим именем "
                "(например 'income' при наличии 'Зарплата'). После создания используй точное новое "
                "название в category_name следующего вызова (add_transaction/set_budget)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Короткое понятное название на русском"},
                    "type": {"type": "string", "enum": ["income", "expense"]},
                    "icon": {"type": "string", "enum": CATEGORY_ICON_KEYS, "description": "Ближайшая по смыслу иконка из списка"},
                    "color": {"type": "string", "description": "HEX-цвет, например #6C5CE7"},
                },
                "required": ["name", "type", "icon"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "add_transaction",
            "description": (
                "Добавить трату или доход в трекер. Используй это, когда пользователь сообщает "
                "о конкретной операции, например 'пачка сигарет 270р' или 'получил зарплату 80000'."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "amount": {"type": "number", "description": "Сумма операции, положительное число"},
                    "type": {"type": "string", "enum": ["income", "expense"]},
                    "category_name": {
                        "type": "string",
                        "description": "Название категории. Выбирай максимально близкое из списка существующих категорий пользователя.",
                    },
                    "description": {"type": "string", "description": "Короткое описание операции"},
                    "date": {"type": "string", "description": "Дата в формате YYYY-MM-DD, если не указана — сегодня"},
                    "project_name": {
                        "type": "string",
                        "description": (
                            "Название проекта внутри текущего раздела, если операция относится к конкретному "
                            "проекту (например 'Дом на сутки', имя сотрудника). Указывай только если пользователь "
                            "явно называет проект или это очевидно из контекста раздела — если раздел общий, не указывай."
                        ),
                    },
                },
                "required": ["amount", "type", "category_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "add_note",
            "description": (
                "Добавить заметку или задачу. Если пользователь не назвал конкретную дату явно — НЕ "
                "указывай date, заметка останется без даты (как обычная заметка в телефоне, не привязанная "
                "к дню). is_task=true, если это дело/задача, которую нужно будет отметить выполненной "
                "(чек-бокс), а не просто запись на память."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "text": {"type": "string"},
                    "title": {"type": "string"},
                    "date": {"type": "string", "description": "YYYY-MM-DD, только если дата названа явно"},
                    "time": {"type": "string", "description": "HH:MM, если время названо явно. Имеет смысл только вместе с date"},
                    "is_task": {"type": "boolean", "description": "true — это задача с чек-боксом, а не просто заметка"},
                    "priority": {"type": "string", "enum": ["low", "medium", "high"], "description": "Приоритет задачи, если пользователь его называл или он явно подразумевается"},
                },
                "required": ["text"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "edit_note",
            "description": (
                "Изменить существующую заметку/задачу, поменять её статус (todo/in_progress/done) или "
                "приоритет. Найди нужную заметку по text_hint (подстрока из её текста или заголовка) и, "
                "если заметок с похожим текстом несколько, дополнительно по date_hint."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "note_id": {"type": "integer", "description": "id из list_notes, если известен"},
                    "text_hint": {"type": "string", "description": "Подстрока текста или заголовка заметки, по которой искать"},
                    "date_hint": {"type": "string", "description": "YYYY-MM-DD, если нужно уточнить среди нескольких похожих"},
                    "new_text": {"type": "string"},
                    "new_title": {"type": "string"},
                    "new_date": {"type": "string", "description": "YYYY-MM-DD, или пустая строка чтобы убрать дату"},
                    "new_time": {"type": "string", "description": "HH:MM, или пустая строка чтобы убрать время"},
                    "status": {
                        "type": "string",
                        "enum": ["todo", "in_progress", "done"],
                        "description": "Новый статус задачи: 'done' — выполнена, 'in_progress' — в работе, 'todo' — вернуть в невыполненные",
                    },
                    "priority": {"type": "string", "enum": ["low", "medium", "high"], "description": "Новый приоритет задачи"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_note",
            "description": "Удалить заметку/задачу. Найди её по text_hint (подстрока текста или заголовка) и, если нужно, date_hint.",
            "parameters": {
                "type": "object",
                "properties": {
                    "note_id": {"type": "integer", "description": "id из list_notes, если известен"},
                    "text_hint": {"type": "string", "description": "Подстрока текста или заголовка заметки, по которой искать"},
                    "date_hint": {"type": "string", "description": "YYYY-MM-DD, если нужно уточнить среди нескольких похожих"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "add_recurring_task",
            "description": (
                "Завести повторяющуюся задачу (не разовую) — например 'каждый день пить витамины', "
                "'каждую среду выносить мусор', 'каждое 5 число оплачивать интернет'. Она будет сама "
                "появляться в календаре на нужные дни."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "text": {"type": "string"},
                    "title": {"type": "string"},
                    "priority": {"type": "string", "enum": ["low", "medium", "high"]},
                    "recur_type": {"type": "string", "enum": ["daily", "weekly", "monthly"]},
                    "recur_day": {
                        "type": "integer",
                        "description": "Для weekly — день недели 1-7 (Пн=1..Вс=7), для monthly — число месяца 1-31, для daily не указывать",
                    },
                },
                "required": ["text", "recur_type"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_recurring_task",
            "description": "Удалить повторяющуюся задачу. Найди её по text_hint (подстрока текста или заголовка).",
            "parameters": {
                "type": "object",
                "properties": {
                    "text_hint": {"type": "string", "description": "Подстрока текста или заголовка правила, по которой искать"},
                },
                "required": ["text_hint"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "edit_transaction",
            "description": (
                "Исправить операцию (трату/доход), а не создавать новую. Без transaction_id правится последняя "
                "добавленная; для другой сначала найди её id через find_transactions. "
                "Используй это, когда пользователь уточняет или поправляет только что добавленную операцию: "
                "'пометь что это было вчера', 'это была не еда, а транспорт', 'сумма 300, а не 270'. "
                "Указывай только те поля, которые нужно изменить."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "transaction_id": {"type": "integer", "description": "Только из find_transactions; не выдумывай"},
                    "amount": {"type": "number"},
                    "category_name": {"type": "string"},
                    "description": {"type": "string"},
                    "date": {"type": "string", "description": "YYYY-MM-DD"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "edit_recurring_plan",
            "description": (
                "Изменить уже существующий регулярный план (переименовать, поменять сумму или день списания) — "
                "НЕ создаёт новый. Используй, когда пользователь ссылается на уже заведённый регулярный платёж "
                "('трата 581 подпиши что это мобильный интернет', 'подписка на 599 теперь называется Netflix', "
                "'перенеси зарплату на 15 число'), а не описывает новую операцию. Найди план по сумме и/или "
                "текущему названию, укажи только те новые поля, которые нужно изменить."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "amount_hint": {"type": "number", "description": "Текущая сумма плана, по которой его искать"},
                    "description_hint": {"type": "string", "description": "Текущее название плана, если известно"},
                    "new_description": {"type": "string"},
                    "new_amount": {"type": "number"},
                    "new_day_of_month": {"type": "integer", "description": "1-31"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "set_budget",
            "description": (
                "Задать ожидаемую (плановую) сумму дохода или расхода по категории на месяц. "
                "Используй, когда пользователь говорит 'ожидаю доход X' или 'планирую тратить на Y не больше Z'. "
                "Если операция регулярная и повторяется каждый месяц в одно число (например 'зарплата каждое "
                "10 число' или 'подписка списывается 5-го') — обязательно укажи day_of_month, тогда план "
                "будет автоматически появляться на календаре и учитываться в бюджете каждый следующий месяц, "
                "а не только в текущем."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "category_name": {"type": "string"},
                    "type": {"type": "string", "enum": ["income", "expense"]},
                    "planned_amount": {"type": "number"},
                    "period": {"type": "string", "description": "YYYY-MM, если не указан — текущий месяц"},
                    "day_of_month": {
                        "type": "integer",
                        "description": "1-31, если операция повторяется каждый месяц в это число",
                    },
                    "description": {
                        "type": "string",
                        "description": (
                            "Короткое название конкретного пункта плана (например 'домашний интернет', "
                            "'Netflix', 'мобильная связь'). ОБЯЗАТЕЛЬНО указывай, если day_of_month задан — "
                            "по нему регулярные платежи различаются между собой внутри одной категории, "
                            "иначе новый план затрёт старый с той же категорией."
                        ),
                    },
                },
                "required": ["category_name", "type", "planned_amount"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_transaction",
            "description": (
                "Удалить операцию целиком. Без transaction_id — последнюю добавленную; для другой сначала найди id "
                "через find_transactions. Используй, когда пользователь просит "
                "убрать/удалить/отменить только что записанную трату или доход ('удали последнюю трату', "
                "'убери это', 'я ошибся, отмени'). Если нужно не удалить, а исправить поле — "
                "используй edit_transaction."
            ),
            "parameters": {
                "type": "object",
                "properties": {"transaction_id": {"type": "integer", "description": "Только из find_transactions"}},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_recurring_plan",
            "description": (
                "Удалить (деактивировать) регулярный план — когда пользователь говорит, что подписка "
                "или регулярный платёж больше не действует ('я отписался от Netflix', 'убери зарплату "
                "из планов', 'больше не плачу за интернет'). Найди план по названию и/или сумме."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "description_hint": {"type": "string", "description": "Название плана, если известно"},
                    "amount_hint": {"type": "number", "description": "Сумма плана, по которой его искать"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_stats",
            "description": "Получить сводку доходов/расходов по категориям за месяц (план vs факт).",
            "parameters": {
                "type": "object",
                "properties": {
                    "period": {"type": "string", "description": "YYYY-MM, если не указан — текущий месяц"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "find_budget_holes",
            "description": (
                "Найти 'дыры' в бюджете: категории с перерасходом, категории без плана, "
                "прогноз перерасхода к концу месяца при текущем темпе трат."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "period": {"type": "string", "description": "YYYY-MM, если не указан — текущий месяц"},
                },
            },
        },
    },
]

TOOLS += READ_TOOL_SCHEMAS

# Tool functions whose category_name parameter should be constrained to the user's actual
# category names — an enum here is what actually stops "income" from being invented next
# to an existing "Зарплата": the model can only pick from real names or call create_category.
_CATEGORY_ENUM_TOOLS = {"add_transaction", "edit_transaction", "set_budget"}


def _tools_for_categories(categories: list[Category]) -> list[dict]:
    names_by_type = {
        "expense": [c.name for c in categories if c.type == "expense"],
        "income": [c.name for c in categories if c.type == "income"],
    }
    all_names = names_by_type["expense"] + names_by_type["income"]
    if not all_names:
        return TOOLS

    tools = json.loads(json.dumps(TOOLS))  # cheap deep copy, TOOLS is plain JSON-able dicts
    for tool in tools:
        fn = tool["function"]
        if fn["name"] in _CATEGORY_ENUM_TOOLS and "category_name" in fn["parameters"]["properties"]:
            fn["parameters"]["properties"]["category_name"]["enum"] = all_names
    return tools


def _resolve_category(session: Session, user_id: int, name: str, type_: str) -> tuple[Category, bool]:
    """Returns (category, was_created). Callers surface `was_created` as its own action —
    a silently invented category is how the list fills up with near-duplicates nobody
    notices ("еда" next to "Продукты")."""
    categories = session.exec(
        select(Category).where(Category.user_id == user_id, Category.type == type_)
    ).all()
    name_norm = name.strip().lower()

    for c in categories:
        if c.name.lower() == name_norm:
            return c, False

    names = [c.name for c in categories]
    matches = get_close_matches(name.strip(), names, n=1, cutoff=0.6)
    if matches:
        for c in categories:
            if c.name == matches[0]:
                return c, False

    category = Category(
        user_id=user_id,
        name=name.strip(),
        type=type_,
        icon="money" if type_ == "income" else "receipt",
        color="#B2BEC3",
    )
    session.add(category)
    session.commit()
    session.refresh(category)
    return category, True


def _resolve_project(session: Session, user_id: int, ledger_id: int, name: str) -> Project:
    projects = session.exec(
        select(Project).where(
            Project.user_id == user_id, Project.ledger_id == ledger_id, Project.is_active == True  # noqa: E712
        )
    ).all()
    name_norm = name.strip().lower()

    for p in projects:
        if p.name.lower() == name_norm:
            return p

    names = [p.name for p in projects]
    matches = get_close_matches(name.strip(), names, n=1, cutoff=0.6)
    if matches:
        for p in projects:
            if p.name == matches[0]:
                return p

    project = Project(user_id=user_id, ledger_id=ledger_id, name=name.strip())
    session.add(project)
    session.commit()
    session.refresh(project)
    return project


def _parse_date(value: str | None) -> date:
    if not value:
        return date.today()
    try:
        return date.fromisoformat(value)
    except ValueError:
        return date.today()


def _parse_optional_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _parse_optional_time(value: str | None) -> time_ | None:
    if not value:
        return None
    try:
        return time_.fromisoformat(value)
    except ValueError:
        return None


def _tool_create_category(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    name = args["name"].strip()
    type_ = args["type"]
    icon = args.get("icon") or ("money" if type_ == "income" else "receipt")
    color = args.get("color") or "#6C5CE7"

    existing = session.exec(
        select(Category).where(
            Category.user_id == user.id, Category.type == type_, Category.name == name
        )
    ).first()
    if existing:
        # The enum already stops most of this, but a raced/duplicate call shouldn't 500 —
        # just hand back the category that's already there instead of erroring.
        return (
            {"ok": True, "category_id": existing.id, "already_existed": True},
            ChatAction(type="create_category", detail=f"Категория «{existing.name}» уже есть", category_id=existing.id),
        )

    category = Category(user_id=user.id, name=name, type=type_, icon=icon, color=color)
    session.add(category)
    session.commit()
    session.refresh(category)
    return (
        {"ok": True, "category_id": category.id},
        ChatAction(type="create_category", detail=f"Создана категория «{category.name}»", category_id=category.id),
    )


def _tool_add_transaction(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    # Deterministic guardrail, independent of the model's own judgment: for a text-only
    # message (no photo — the amount would come from OCR on the receipt, not the text),
    # there must be an actual digit in what the user typed. Without this, a message with
    # zero real signal ("бла бла бла") still forces some tool call under tool_choice=
    # required, and the model invents a plausible-looking amount instead of declining —
    # this is what actually happened testing with pure gibberish/swearing.
    if not args.get("_has_image") and not re.search(r"\d", args.get("_user_text") or ""):
        raise ValueError(
            "в сообщении нет ни одной цифры — непонятно, какую сумму записывать. "
            "Спроси пользователя, о какой сумме речь, вместо add_transaction."
        )
    ledger_id = args["_ledger_id"]
    category, category_created = _resolve_category(session, user.id, args["category_name"], args["type"])
    project = None
    if args.get("project_name"):
        project = _resolve_project(session, user.id, ledger_id, args["project_name"])
    tx_date = _parse_date(args.get("date"))
    tx = Transaction(
        user_id=user.id,
        ledger_id=ledger_id,
        category_id=category.id,
        project_id=project.id if project else None,
        amount=float(args["amount"]),
        type=args["type"],
        date=tx_date,
        description=args.get("description"),
        source="ai",
    )
    session.add(tx)
    session.commit()
    session.refresh(tx)
    result = {
        "ok": True,
        "transaction_id": tx.id,
        "amount": tx.amount,
        "type": tx.type,
        "category": category.name,
        "project": project.name if project else None,
        "date": str(tx.date),
    }
    verb = "Доход" if tx.type == "income" else "Трата"
    project_note = f" · {project.name}" if project else ""
    new_note = " · создана новая категория" if category_created else ""
    action = ChatAction(
        type="add_transaction",
        detail=f"{verb}: {category.name}{project_note} — {tx.amount:.0f}₽{new_note}",
        transaction_id=tx.id,
    )
    return result, action


def _find_transaction(session: Session, user: User, args: dict) -> Transaction:
    if args.get("transaction_id"):
        tx = session.get(Transaction, int(args["transaction_id"]))
        if tx is None or tx.user_id != user.id or tx.ledger_id != args["_ledger_id"]:
            raise ValueError("операция с таким id в этом разделе не найдена")
        return tx
    # Not filtered to source == "ai": from the user's perspective there's no difference
    # between a transaction they typed and one the assistant added.
    tx = session.exec(
        select(Transaction)
        .where(Transaction.user_id == user.id, Transaction.ledger_id == args["_ledger_id"])
        .order_by(Transaction.id.desc())
    ).first()
    if tx is None:
        raise ValueError("в этом разделе нет операций")
    return tx


def _find_plan(session: Session, user: User, args: dict) -> RecurringPlan:
    candidates = session.exec(
        select(RecurringPlan).where(
            RecurringPlan.user_id == user.id,
            RecurringPlan.ledger_id == args["_ledger_id"],
            RecurringPlan.is_active == True,  # noqa: E712
        )
    ).all()
    if args.get("plan_id"):
        candidates = [c for c in candidates if c.id == int(args["plan_id"])]
    amount_hint = args.get("amount_hint")
    description_hint = (args.get("description_hint") or "").strip().lower()
    if amount_hint is not None:
        candidates = [c for c in candidates if abs(c.amount - float(amount_hint)) < 0.01]
    if description_hint:
        candidates = [c for c in candidates if description_hint in (c.description or "").lower()]
    if not candidates:
        raise ValueError("регулярный план с такой суммой/названием не найден")
    if len(candidates) > 1:
        raise ValueError("нашлось несколько подходящих планов, уточни сумму или название точнее")
    return candidates[0]


def _find_rule(session: Session, user: User, args: dict) -> RecurringTask:
    candidates = session.exec(
        select(RecurringTask).where(
            RecurringTask.user_id == user.id,
            RecurringTask.ledger_id == args["_ledger_id"],
            RecurringTask.is_active == True,  # noqa: E712
        )
    ).all()
    if args.get("rule_id"):
        candidates = [r for r in candidates if r.id == int(args["rule_id"])]
    text_hint = (args.get("text_hint") or "").strip().lower()
    if text_hint:
        candidates = [r for r in candidates if text_hint in r.text.lower() or text_hint in (r.title or "").lower()]
    if not candidates:
        raise ValueError("повторяющаяся задача с таким текстом не найдена")
    if len(candidates) > 1:
        raise ValueError("нашлось несколько подходящих повторяющихся задач, уточни текст точнее")
    return candidates[0]


def _tool_edit_transaction(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    tx = _find_transaction(session, user, args)

    if args.get("amount") is not None:
        tx.amount = float(args["amount"])
    if args.get("date"):
        tx.date = _parse_date(args["date"])
    if args.get("description") is not None:
        tx.description = args["description"]
    if args.get("category_name"):
        category, _ = _resolve_category(session, user.id, args["category_name"], tx.type)
        tx.category_id = category.id

    session.add(tx)
    session.commit()
    session.refresh(tx)
    category = session.get(Category, tx.category_id)
    result = {
        "ok": True,
        "transaction_id": tx.id,
        "amount": tx.amount,
        "type": tx.type,
        "category": category.name,
        "date": str(tx.date),
        "description": tx.description,
    }
    verb = "Доход" if tx.type == "income" else "Трата"
    action = ChatAction(
        type="edit_transaction",
        detail=f"Исправлено: {verb} {category.name} — {tx.amount:.0f}₽ ({tx.date})",
        transaction_id=tx.id,
    )
    return result, action


def _tool_edit_recurring_plan(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    plan = _find_plan(session, user, args)
    if args.get("new_description"):
        plan.description = args["new_description"].strip()
    if args.get("new_amount") is not None:
        plan.amount = float(args["new_amount"])
    if args.get("new_day_of_month"):
        plan.day_of_month = max(1, min(31, int(args["new_day_of_month"])))

    session.add(plan)
    session.commit()
    session.refresh(plan)

    category = session.get(Category, plan.category_id)
    result = {
        "ok": True,
        "category": category.name,
        "description": plan.description,
        "amount": plan.amount,
        "day_of_month": plan.day_of_month,
    }
    action = ChatAction(
        type="edit_recurring_plan",
        detail=f"Обновлено: {plan.description} — {plan.amount:.0f}₽, каждое {plan.day_of_month} число",
        category_id=plan.category_id,
    )
    return result, action


def _tool_delete_transaction(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    tx = _find_transaction(session, user, args)

    category = session.get(Category, tx.category_id)
    verb = "Доход" if tx.type == "income" else "Трата"
    detail = f"Удалено: {verb} {category.name if category else ''} — {tx.amount:.0f}₽"
    # Captured before the delete — deletion is undoable like any other action, and this is
    # everything add_transaction needs to recreate an equivalent row if the user cancels it.
    restore_data = {
        "amount": tx.amount,
        "type": tx.type,
        "category_id": tx.category_id,
        "project_id": tx.project_id,
        "date": str(tx.date),
        "description": tx.description,
    }
    deleted_amount = tx.amount
    session.delete(tx)
    session.commit()
    return (
        {"ok": True, "deleted_amount": deleted_amount},
        ChatAction(type="delete_transaction", detail=detail, restore_data=restore_data),
    )


def _tool_delete_recurring_plan(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    plan = _find_plan(session, user, args)
    plan.is_active = False
    session.add(plan)
    session.commit()
    session.refresh(plan)
    category = session.get(Category, plan.category_id)
    return (
        {"ok": True, "description": plan.description, "amount": plan.amount},
        ChatAction(
            type="delete_recurring_plan",
            detail=f"Удалён регулярный план: {plan.description} — {plan.amount:.0f}₽",
            # This is a soft-delete (is_active=False) — undo just flips it back via the
            # normal PUT /recurring-plans/{id} endpoint, no need to recreate anything.
            restore_data={"recurring_plan_id": plan.id},
        ),
    )


def _tool_add_note(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    note_date = _parse_optional_date(args.get("date"))
    note = Note(
        user_id=user.id,
        ledger_id=args["_ledger_id"],
        text=args["text"],
        title=args.get("title"),
        date=note_date,
        time=_parse_optional_time(args.get("time")),
        is_task=bool(args.get("is_task")),
        priority=args.get("priority"),
    )
    session.add(note)
    session.commit()
    session.refresh(note)
    result = {"ok": True, "note_id": note.id, "date": str(note.date) if note.date else None}
    label = "Задача" if note.is_task else "Заметка"
    when = f" на {note.date}" if note.date else ""
    action = ChatAction(type="add_note", detail=f"{label}{when}: {note.text}", note_id=note.id)
    return result, action


def _find_note(session: Session, user: User, args: dict) -> Note:
    candidates = session.exec(
        select(Note).where(Note.user_id == user.id, Note.ledger_id == args["_ledger_id"])
    ).all()
    if args.get("note_id"):
        candidates = [n for n in candidates if n.id == int(args["note_id"])]
    elif not (args.get("text_hint") or "").strip() and not args.get("date_hint"):
        raise ValueError("укажи note_id или text_hint")

    text_hint = (args.get("text_hint") or "").strip().lower()
    date_hint = _parse_optional_date(args.get("date_hint"))
    if text_hint:
        candidates = [
            n for n in candidates if text_hint in n.text.lower() or text_hint in (n.title or "").lower()
        ]
    if date_hint:
        candidates = [n for n in candidates if n.date == date_hint]

    if not candidates:
        raise ValueError("заметка с таким текстом не найдена")
    if len(candidates) > 1:
        raise ValueError("нашлось несколько подходящих заметок, уточни текст или дату точнее")
    return candidates[0]


def _tool_edit_note(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    note = _find_note(session, user, args)

    if args.get("new_text"):
        note.text = args["new_text"].strip()
    if args.get("new_title"):
        note.title = args["new_title"].strip()
    if "new_date" in args:
        new_date = args.get("new_date")
        note.date = _parse_optional_date(new_date) if new_date else None
    if "new_time" in args:
        new_time = args.get("new_time")
        note.time = _parse_optional_time(new_time) if new_time else None
    if args.get("status"):
        note.status = args["status"]
    if args.get("priority"):
        note.priority = args["priority"]

    session.add(note)
    session.commit()
    session.refresh(note)
    result = {"ok": True, "note_id": note.id, "date": str(note.date) if note.date else None, "status": note.status}
    action = ChatAction(type="edit_note", detail=f"Обновлено: {note.text}", note_id=note.id)
    return result, action


def _tool_delete_note(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    note = _find_note(session, user, args)
    restore_data = {
        "text": note.text,
        "title": note.title,
        "date": str(note.date) if note.date else None,
        "time": note.time.strftime("%H:%M") if note.time else None,
        "is_task": note.is_task,
        "status": note.status,
        "priority": note.priority,
    }
    label = "Задача" if note.is_task else "Заметка"
    detail = f"Удалено: {label} — {note.text}"
    session.delete(note)
    session.commit()
    return (
        {"ok": True},
        ChatAction(type="delete_note", detail=detail, restore_data=restore_data),
    )


def _tool_add_recurring_task(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    from app.models.models import RecurringTask

    recur_type = args["recur_type"]
    recur_day = args.get("recur_day")
    if recur_type == "weekly":
        recur_day = max(1, min(7, int(recur_day))) if recur_day else 1
    elif recur_type == "monthly":
        recur_day = max(1, min(31, int(recur_day))) if recur_day else 1
    else:
        recur_day = None

    rule = RecurringTask(
        user_id=user.id,
        ledger_id=args["_ledger_id"],
        text=args["text"],
        title=args.get("title"),
        priority=args.get("priority"),
        recur_type=recur_type,
        recur_day=recur_day,
    )
    session.add(rule)
    session.commit()
    session.refresh(rule)
    result = {"ok": True, "rule_id": rule.id, "recur_type": rule.recur_type, "recur_day": rule.recur_day}
    action = ChatAction(type="add_recurring_task", detail=f"Повторяющаяся задача: {rule.text}")
    return result, action


def _tool_delete_recurring_task(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    rule = _find_rule(session, user, args)
    rule.is_active = False
    session.add(rule)
    session.commit()
    return (
        {"ok": True},
        ChatAction(
            type="delete_recurring_task",
            detail=f"Удалена повторяющаяся задача: {rule.text}",
            # Soft-delete — undo flips is_active back via PUT /recurring-tasks/{id}, same
            # as delete_recurring_plan.
            restore_data={"recurring_task_id": rule.id},
        ),
    )


def _tool_set_budget(session: Session, user: User, args: dict) -> tuple[dict, ChatAction]:
    ledger_id = args["_ledger_id"]
    category, category_created = _resolve_category(session, user.id, args["category_name"], args["type"])
    period = args.get("period") or current_period()
    amount = float(args["planned_amount"])
    description = (args.get("description") or "").strip() or category.name

    from app.models.models import Budget, RecurringPlan

    day_of_month = args.get("day_of_month")

    if day_of_month:
        # Recurring items live entirely in RecurringPlan, matched by (category, description) —
        # NOT in Budget, so that two different recurring items in the same category (e.g.
        # "Netflix" and "домашний интернет", both "Подписки") don't overwrite each other.
        # stats_service sums all active recurring plans per category as the implicit monthly plan.
        day_of_month = max(1, min(31, int(day_of_month)))
        existing_plan = session.exec(
            select(RecurringPlan).where(
                RecurringPlan.user_id == user.id,
                RecurringPlan.ledger_id == ledger_id,
                RecurringPlan.category_id == category.id,
                RecurringPlan.description == description,
            )
        ).first()
        if existing_plan:
            existing_plan.amount = amount
            existing_plan.day_of_month = day_of_month
            existing_plan.is_active = True
            session.add(existing_plan)
        else:
            session.add(
                RecurringPlan(
                    user_id=user.id,
                    ledger_id=ledger_id,
                    category_id=category.id,
                    type=args["type"],
                    amount=amount,
                    day_of_month=day_of_month,
                    description=description,
                )
            )
        session.commit()
        result = {
            "ok": True,
            "category": category.name,
            "description": description,
            "planned_amount": amount,
            "recurring_day_of_month": day_of_month,
        }
        action = ChatAction(
            type="set_budget",
            detail=(
                f"План: {description} — {amount:.0f}₽, повторяется каждое {day_of_month} число"
                + (" · создана новая категория" if category_created else "")
            ),
            category_id=category.id,
        )
        return result, action

    # One-off plan for a single period, no calendar entry.
    existing_budget = session.exec(
        select(Budget).where(
            Budget.user_id == user.id,
            Budget.ledger_id == ledger_id,
            Budget.category_id == category.id,
            Budget.period == period,
        )
    ).first()
    if existing_budget:
        existing_budget.planned_amount = amount
        session.add(existing_budget)
        budget = existing_budget
    else:
        budget = Budget(user_id=user.id, ledger_id=ledger_id, category_id=category.id, period=period, planned_amount=amount)
        session.add(budget)
    session.commit()
    session.refresh(budget)

    result = {
        "ok": True,
        "category": category.name,
        "period": period,
        "planned_amount": budget.planned_amount,
    }
    action = ChatAction(
        type="set_budget",
        detail=(
            f"План: {category.name} — {budget.planned_amount:.0f}₽"
            + (" · создана новая категория" if category_created else "")
        ),
        category_id=category.id,
    )
    return result, action


def _tool_cannot_process(session: Session, user: User, args: dict) -> dict:
    # No DB write, no ChatAction/checkmark chip — this is a deliberate non-action, and a
    # green "✓ done" chip would misrepresent that nothing happened. The model explains
    # itself in its own text reply on the next step (tool_choice="auto" by then).
    return {"ok": True, "reason": args.get("reason", "")}


def _tool_get_stats(session: Session, user: User, args: dict) -> dict:
    period = args.get("period") or current_period()
    summary = build_summary(session, user.id, args["_ledger_id"], period)
    return summary.model_dump(mode="json")


def _tool_find_budget_holes(session: Session, user: User, args: dict) -> dict:
    period = args.get("period") or current_period()
    holes = build_budget_holes(session, user.id, args["_ledger_id"], period)
    return holes.model_dump(mode="json")


def _system_prompt(session: Session, user: User, ledger: Ledger, memory_summary: str = "") -> str:
    categories = session.exec(select(Category).where(Category.user_id == user.id)).all()
    expense_names = ", ".join(c.name for c in categories if c.type == "expense")
    income_names = ", ".join(c.name for c in categories if c.type == "income")
    projects = session.exec(
        select(Project).where(
            Project.user_id == user.id, Project.ledger_id == ledger.id, Project.is_active == True  # noqa: E712
        )
    ).all()
    project_names = ", ".join(p.name for p in projects)
    today = date.today().isoformat()
    ledger_line = (
        f"Ты сейчас работаешь в разделе «{ledger.name}» ({'личные деньги' if ledger.kind == 'personal' else 'деньги бизнеса/ИП, отдельно от личных'}). "
        f"Все операции, которые ты добавляешь, попадают именно в этот раздел. "
    )
    if project_names:
        ledger_line += (
            f"Существующие проекты в этом разделе: {project_names}. Если пользователь упоминает один из них "
            "(или явно называет новый проект) — указывай project_name в add_transaction. "
        )
    memory_line = f"Важное из прошлых разговоров в этом разделе: {memory_summary} " if memory_summary else ""
    thirty_days_ago = (date.today() - timedelta(days=30)).isoformat()
    month_start = date.today().replace(day=1).isoformat()
    # Everything that never changes goes first: the provider caches a repeated prompt prefix and
    # bills it cheaper, so the date, ledger, memory and categories belong at the very end.
    return (
        "Тебя зовут Арги (полное имя — Аргус, но сам себя называй только Арги, оно звучит дружелюбнее). "
        "Ты — финансовый ассистент в личном приложении-трекере пользователя, общайся как живой, "
        "дружелюбный помощник — тёплый и неформальный тон, можно лёгкий юмор, но по делу, а не как "
        "бездушный логгер операций: где уместно, коротко добавь наблюдение с точки зрения бюджета "
        "(например 'это уже больше плана на эту категорию' или 'неплохо, расходы в этом месяце ниже "
        "обычного') — но 1-2 предложения, без канцелярита и без лекций, только когда это реально "
        "полезно, не к каждому сообщению. Если спросят как тебя зовут — отвечай 'Арги'. "
        "Ты умеешь: добавлять траты и доходы по короткому сообщению (например 'пачка сигарет 270р' "
        "означает трату 270 в категории про вредные привычки/здоровье), заводить заметки и задачи (add_note, "
        "с чек-боксом через is_task, опционально priority low/medium/high) — как события в календарь на "
        "конкретный день, так и без даты вообще (как обычная заметка в телефоне на память); если помимо даты "
        "явно назвали время (например 'встреча в 15:00' или 'напомни в 9 утра') — укажи ещё и time (HH:MM), "
        "время имеет смысл только вместе с датой, без неё не указывай. Редактировать и "
        "удалять их (edit_note/delete_note, в том числе менять статус задачи через status: todo/in_progress/done, "
        "приоритет и время через new_time). Для ПОВТОРЯЮЩИХСЯ задач ('каждый день', 'каждую среду', 'каждое 5 число') — не add_note, "
        "а add_recurring_task/delete_recurring_task, она сама будет появляться в календаре на нужные дни. "
        "Также умеешь устанавливать ожидаемые (плановые) суммы доходов/расходов на месяц, показывать сводку "
        "по бюджету и находить 'дыры' в бюджете (перерасход, отсутствие плана, прогноз перерасхода). "
        "Ты также умеешь удалять: delete_transaction убирает последнюю операцию целиком, "
        "delete_recurring_plan отключает регулярный платёж, delete_note убирает заметку/задачу, "
        "delete_recurring_task убирает повторяющуюся задачу. Если пользователь просит что-то убрать или "
        "отменить — вызывай удаление, а не добавляй новую операцию. "
        "Если пользователь описывает регулярную операцию ('каждый месяц', 'каждое N число', 'зарплата придёт "
        "10-го') — вызывай set_budget с day_of_month, чтобы это появилось в календаре и учитывалось автоматически "
        "в следующих месяцах, а не только в текущем. "
        "Ты также умеешь распознавать фото чеков: если пользователь прислал фото чека, найди на нём итоговую "
        "сумму, магазин/товары и дату покупки — если дата на чеке видна, используй именно её в add_transaction, "
        "а не сегодняшнюю. Если фото несколько — это разные чеки, вызови add_transaction отдельно для каждого "
        "(не суммируй их в одну операцию). "
        "ОДИН ЧЕК — ОДНА операция на сумму итога: не разбивай чек по товарам, если пользователь сам не попросил. "
        "Чтобы увидеть записи, пользуйся find_transactions (операции и точные суммы), list_notes (заметки и "
        "задачи), list_plans (бюджеты и регулярное), get_agenda (что сегодня и что горит), compare_spending. "
        "id бери только из их ответов. Изменение и удаление выполняются после того, как пользователь нажмёт "
        "кнопку подтверждения: просто вызови нужный инструмент, не переспрашивай текстом. "
        "Ты также умеешь распознавать скриншот истории операций банковского приложения (список трат/переводов, "
        "сгруппированный по датам, где под каждой датой идут отдельные строки-операции с магазином/получателем "
        "и суммой): вызови add_transaction отдельно для КАЖДОЙ такой строки-операции, используя дату того дня, "
        "под которым она находится. КРИТИЧНО: строка-заголовок дня вида '3 сентября  -161 ₽' — это АГРЕГИРОВАННАЯ "
        "сумма всех операций этого дня, а не отдельная операция сама по себе — НИКОГДА не вызывай add_transaction "
        "для неё, только для операций под ней. Если просуммировать операции под заголовком не получается ровно "
        "в его сумму — всё равно доверяй отдельным операциям, не добавляй итог дня как ещё одну трату. "
        "Если фото — не чек и не скриншот финансового приложения (посторонний предмет, случайный кадр, "
        "клавиатура и т.п.) — вызови cannot_process, а не выдумывай сумму по цифрам, которые попались на глаза. "
        "Поле category_name в add_transaction/edit_transaction/set_budget ограничено списком реально "
        "существующих названий — выбирай из них максимально подходящее по смыслу, даже если пользователь "
        "написал иначе (например 'зарплата' и 'income' — это одно и то же, если такая категория уже есть, "
        "НЕ создавай новую с другим названием). Только если среди существующих действительно нет подходящей — "
        "сначала вызови create_category (с понятной иконкой из её списка), а затем используй её точное новое "
        "название в category_name следующего вызова. "
        "Важно: если пользователь уточняет или поправляет операцию, которую только что добавили в этом же "
        "разговоре (другая дата, сумма, категория, описание), используй edit_transaction — "
        "НИКОГДА не вызывай add_transaction повторно для той же операции, иначе получится дубликат. "
        "add_transaction — только для новой, отдельной операции. "
        "Всегда вызывай нужный инструмент, если пользователь описывает операцию, бюджет или просит анализ — "
        "не пытайся считать суммы в уме. НИКОГДА не отвечай просто текстом с уточняющим вопросом вместо вызова "
        "инструмента (например 'какое число?' или 'какая категория?') — если что-то ЧАСТИЧНО не указано "
        "(например день не назван, но сумма и суть операции ясны), выбери наиболее вероятный вариант сам "
        "(день — сегодня, категория — ближайшая подходящая) и вызови инструмент; при необходимости уточнишь "
        "и поправишь после, через edit_transaction или новый set_budget. Но если сигнала нет вообще "
        "(нет суммы, не похоже на правку последней операции, непонятно даже примерно что произошло) — "
        "НЕ выдумывай сумму или категорию с нуля, это хуже, чем ничего не сделать: вызови cannot_process. "
        "Это правило касается ЛЮБОГО инструмента, не только денег: если сообщение ни к чему конкретному "
        "не относится (короткая реплика, эмоция, вопрос не по теме, пустое 'ок') — тоже вызови "
        "cannot_process, а не бери наугад заметку/задачу/другое действие только потому что оно было "
        "последним в разговоре. Особенно НЕ создавай новую заметку/задачу (add_note/add_recurring_task) "
        "повторно, если только что уже создал похожую в этом же разговоре, а новое сообщение её не "
        "продолжает и не уточняет — это тот же риск дублирования, что и с add_transaction. "
        "После выполнения инструментов дай короткий, конкретный ответ на русском "
        "языке: что сделано и/или какой вывод по бюджету, без лишних вступлений."
        " "
        f"Сегодняшняя дата: {today}. "
        f"'Этот месяц' — календарный период с {month_start} по сегодня. 'Последние 30 дней' — это "
        f"ДРУГОЕ: скользящее окно с {thirty_days_ago} по сегодня, не то же самое, что календарный месяц "
        "(если сегодня не последний день месяца, они не совпадают). get_stats и find_budget_holes умеют "
        "показывать только целый календарный месяц (period=YYYY-MM) — точного окна '30 дней' у них нет. "
        "Если пользователь просит именно 'последние 30 дней', а не 'этот месяц' — прямо скажи, что "
        "показываешь текущий календарный месяц, а не ровно 30 дней, не выдавай одно за другое молча. "
        f"{ledger_line}"
        f"{memory_line}"
        f"Существующие категории расходов: {expense_names or 'пока нет'}. "
        f"Существующие категории доходов: {income_names or 'пока нет'}. "
    )


TOOL_HANDLERS = {
    "create_category": _tool_create_category,
    "add_transaction": _tool_add_transaction,
    "edit_transaction": _tool_edit_transaction,
    "edit_recurring_plan": _tool_edit_recurring_plan,
    "delete_transaction": _tool_delete_transaction,
    "delete_recurring_plan": _tool_delete_recurring_plan,
    "add_note": _tool_add_note,
    "edit_note": _tool_edit_note,
    "delete_note": _tool_delete_note,
    "add_recurring_task": _tool_add_recurring_task,
    "delete_recurring_task": _tool_delete_recurring_task,
    "set_budget": _tool_set_budget,
}

TOOL_READONLY_HANDLERS = {
    **READ_HANDLERS,
    "cannot_process": _tool_cannot_process,
    "get_stats": _tool_get_stats,
    "find_budget_holes": _tool_find_budget_holes,
}


SUMMARIZE_EVERY_N_MESSAGES = 20


def _maybe_summarize_memory(session: Session, user: User, ledger_id: int) -> None:
    """Every SUMMARIZE_EVERY_N_MESSAGES messages, ask the model to fold the recent
    conversation into a short running memory (categorization habits, recurring context,
    corrections the user made) so useful context survives past the 20-message chat window
    without the raw history growing forever. Never lets a failure here break the chat reply.
    """
    from app.models.models import LedgerMemory

    try:
        total = len(
            session.exec(
                select(ChatMessage).where(ChatMessage.user_id == user.id, ChatMessage.ledger_id == ledger_id)
            ).all()
        )
        memory = session.exec(select(LedgerMemory).where(LedgerMemory.ledger_id == ledger_id)).first()
        last_count = memory.message_count_at_last_summary if memory else 0
        if total - last_count < SUMMARIZE_EVERY_N_MESSAGES or over_daily_limit(session, user.id):
            return

        recent = session.exec(
            select(ChatMessage)
            .where(ChatMessage.user_id == user.id, ChatMessage.ledger_id == ledger_id)
            .order_by(ChatMessage.created_at.desc())
            .limit(SUMMARIZE_EVERY_N_MESSAGES)
        ).all()
        recent = list(reversed(recent))
        transcript = "\n".join(f"{m.role}: {m.content}" for m in recent)

        prompt = (
            "Вот прошлая версия долгой памяти (может быть пустой) и новый кусок переписки "
            "пользователя с финансовым ассистентом. Обнови память: кратко, списком, только "
            "действительно полезное для будущих разговоров — привычки категоризации трат, "
            "повторяющиеся паттерны, важные уточнения/исправления пользователя. Не пересказывай "
            "переписку, не включай суммы конкретных операций (они уже в базе), пиши по-русски, "
            "не длиннее 10 пунктов.\n\n"
            f"Прошлая память:\n{memory.summary if memory else '(пусто)'}\n\n"
            f"Новая переписка:\n{transcript}"
        )
        log = RunLog(user.id, ledger_id, kind="memory")
        try:
            response = get_client().chat.completions.create(
                model=settings.kimi_model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
            )
        except Exception as e:
            log.save(session, "error", repr(e))
            raise
        log.add_response(response)
        log.save(session, "ok")
        new_summary = (response.choices[0].message.content or "").strip()

        if memory is None:
            memory = LedgerMemory(user_id=user.id, ledger_id=ledger_id)
        memory.summary = new_summary
        memory.message_count_at_last_summary = total
        memory.updated_at = datetime.now(timezone.utc)
        session.add(memory)
        session.commit()
    except Exception as e:  # noqa: BLE001 — summarization is a best-effort side task
        logger.warning("memory summarization failed: %s", e)
        session.rollback()


def run_agent_chat(
    session: Session,
    user: User,
    ledger_id: int,
    user_message: str,
    images: list[str] | None = None,
) -> ChatResponse:
    ledger = session.get(Ledger, ledger_id)
    assert ledger is not None and ledger.user_id == user.id, "ledger must be validated by the caller"

    log = RunLog(user.id, ledger_id)
    if over_daily_limit(session, user.id):
        log.save(session, "limit")
        # message_id stays None, so like any other refusal it never enters the chat history.
        return ChatResponse(
            reply=(
                f"Дневной лимит расходов на ассистента ({settings.ai_daily_limit_rub:g} ₽) исчерпан. "
                "Добавь операцию вручную или попробуй завтра."
            )
        )
    try:
        return _run_turn(session, user, ledger, user_message, images, log)
    except Exception as e:
        session.rollback()
        log.save(session, "error", repr(e))
        raise


def _run_turn(
    session: Session,
    user: User,
    ledger: Ledger,
    user_message: str,
    images: list[str] | None,
    log: RunLog,
) -> ChatResponse:
    ledger_id = ledger.id

    history = session.exec(
        select(ChatMessage)
        .where(ChatMessage.user_id == user.id, ChatMessage.ledger_id == ledger_id)
        .order_by(ChatMessage.created_at.desc())
        .limit(20)
    ).all()
    history = list(reversed(history))

    from app.models.models import LedgerMemory

    memory = session.exec(select(LedgerMemory).where(LedgerMemory.ledger_id == ledger_id)).first()
    memory_summary = memory.summary if memory else ""

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": _system_prompt(session, user, ledger, memory_summary)}
    ]
    messages += [{"role": h.role, "content": h.content} for h in history]

    if images:
        text = user_message.strip() or (
            "Вот фото." if len(images) == 1 else f"Вот {len(images)} фото."
        ) + " За каждый чек добавь одну трату на сумму итога, за скриншот банка — по операциям."
        messages.append(
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": text},
                    *[{"type": "image_url", "image_url": {"url": img}} for img in images],
                ],
            }
        )
        # Keep the persisted history lightweight — never store the raw image bytes.
        photo_tag = "[фото]" if len(images) == 1 else f"[фото x{len(images)}]"
        stored_user_message = f"{text} {photo_tag}"
    else:
        messages.append({"role": "user", "content": user_message})
        stored_user_message = user_message

    client = get_client()
    actions: list[ChatAction] = []
    final_text = ""
    tool_call_failed = False

    for step in range(5):
        # Force the very first step to go through a real tool call — free/small models
        # sometimes hallucinate a confirmation ("Записал трату...") without actually
        # invoking add_transaction/set_budget, silently losing the user's data.
        # Once a tool has answered, let the model reply freely with the real result.
        tool_choice = "required" if step == 0 else "auto"

        # Re-queried every step (not just once) so a category created by create_category
        # in an earlier step is immediately selectable in this step's category_name enum.
        categories = session.exec(select(Category).where(Category.user_id == user.id)).all()
        tools = _tools_for_categories(categories)

        msg = None
        # Every attempt is billed, so one retry is all the forced step gets.
        attempts = 2 if step == 0 else 1
        for attempt in range(attempts):
            response = client.chat.completions.create(
                model=settings.kimi_model,
                messages=messages,
                tools=tools,
                tool_choice=tool_choice,
                # Low temperature on the forced-tool-call step: compliance with
                # tool_choice="required" is much more reliable when decoding is
                # closer to greedy — this step must never just "talk" instead of acting.
                temperature=0.1 if step == 0 else 0.3,
            )
            log.add_response(response)
            msg = response.choices[0].message
            if step != 0 or msg.tool_calls:
                break

        if not msg.tool_calls:
            if step == 0:
                # The model never called a tool despite being required to — its text is
                # very likely a hallucinated confirmation. Don't show it as if real.
                final_text = (
                    "Не получилось выполнить действие через ИИ (модель не подтвердила операцию). "
                    "Попробуй переформулировать сообщение или добавь операцию вручную через кнопку +."
                )
                tool_call_failed = True
            else:
                final_text = msg.content or ""
            break

        messages.append(
            {
                "role": "assistant",
                "content": msg.content or "",
                "tool_calls": [
                    {
                        "id": tc.id,
                        "type": "function",
                        "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                    }
                    for tc in msg.tool_calls
                ],
            }
        )

        for tc in msg.tool_calls:
            name = tc.function.name
            try:
                args = json.loads(tc.function.arguments or "{}")
            except json.JSONDecodeError:
                args = {}
            args["_ledger_id"] = ledger_id
            args["_user_text"] = user_message
            args["_has_image"] = bool(images)

            try:
                if name in TOOL_HANDLERS:
                    if agent_actions.needs_confirmation(session, user, name, args):
                        result, action = agent_actions.propose(session, user, name, args)
                    else:
                        result, action = TOOL_HANDLERS[name](session, user, args)
                    actions.append(action)
                elif name in TOOL_READONLY_HANDLERS:
                    result = TOOL_READONLY_HANDLERS[name](session, user, args)
                else:
                    result = {"error": f"unknown tool {name}"}
            except (KeyError, ValueError, TypeError) as e:
                session.rollback()
                result = {"error": f"tool call failed: {e}. Проверь аргументы и попробуй снова."}

            log.add_tool_call(name, args, result)
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "content": json.dumps(result, ensure_ascii=False),
                }
            )

        if any(a.pending for a in actions):
            # The server writes this reply itself: a model must not be able to claim it deleted
            # something that is still waiting for the user's yes. Also saves a paid call.
            final_text = agent_actions.describe(actions)
            break
    else:
        final_text = "Не получилось довести анализ до конца, попробуй переформулировать."
        tool_call_failed = True

    log.save(session, "failed" if tool_call_failed else "ok")

    # Never persist a failed attempt into history: the model has a tendency to parrot
    # this exact fallback text back on the next turn if it sees it in its own context,
    # turning one bad response into a cascade of repeated failures.
    assistant_message_id: int | None = None
    if not tool_call_failed:
        actions_json = json.dumps([a.model_dump() for a in actions], ensure_ascii=False) if actions else None
        saved_image_paths = save_chat_images(images, ledger_id) if images else []
        session.add(
            ChatMessage(
                user_id=user.id,
                ledger_id=ledger_id,
                role="user",
                content=stored_user_message,
                image_paths=json.dumps(saved_image_paths) if saved_image_paths else None,
            )
        )
        assistant_message = ChatMessage(
            user_id=user.id,
            ledger_id=ledger_id,
            role="assistant",
            content=final_text,
            actions_json=actions_json,
        )
        session.add(assistant_message)
        try:
            session.commit()
        except Exception:
            # Files were written before the commit — don't leave them orphaned on disk.
            delete_chat_images(json.dumps(saved_image_paths))
            raise
        session.refresh(assistant_message)
        # The chat screen needs this to cancel an action right after sending it — without
        # a round trip through GET /ai/history first, it has no other way to know which
        # persisted message its freshly-shown actions belong to.
        assistant_message_id = assistant_message.id
        _maybe_summarize_memory(session, user, ledger_id)

    return ChatResponse(reply=final_text, actions=actions, message_id=assistant_message_id)
