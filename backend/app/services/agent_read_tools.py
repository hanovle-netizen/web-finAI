"""Read-only tools: they let the assistant see records and their ids. Every query is scoped to
the user and the current ledger."""
from datetime import date, timedelta

from sqlmodel import Session, select

from app.models.models import Budget, Category, Note, RecurringPlan, RecurringTask, Transaction, User
from app.services.stats_service import build_spending_comparison, current_period

_LIMIT = 20


def _tool(name: str, description: str, properties: dict) -> dict:
    return {
        "type": "function",
        "function": {"name": name, "description": description, "parameters": {"type": "object", "properties": properties}},
    }


_DATE = {"type": "string", "description": "YYYY-MM-DD"}
_TEXT = {"type": "string", "description": "Подстрока для поиска"}

READ_TOOL_SCHEMAS = [
    _tool(
        "find_transactions",
        "Найти операции и получить их id, строки и точную сумму. Для вопросов 'сколько ушло на такси', "
        "'что я покупал вчера' и перед правкой или удалением НЕ последней операции. "
        "Если просят поменять дату операции, названная дата — новая: ищи по query без date_from и date_to. "
        "Нашёл нужную — сразу вызывай edit_transaction или delete_transaction с её id.",
        {"date_from": _DATE, "date_to": _DATE, "category_name": {"type": "string"}, "query": _TEXT,
         "type": {"type": "string", "enum": ["income", "expense"]}},
    ),
    _tool(
        "list_notes",
        "Показать заметки и задачи с их id.",
        {"query": _TEXT, "only_tasks": {"type": "boolean"},
         "status": {"type": "string", "enum": ["todo", "in_progress", "done"]}, "date_from": _DATE, "date_to": _DATE},
    ),
    _tool("list_plans", "Показать бюджеты месяца, регулярные платежи и повторяющиеся задачи.",
          {"period": {"type": "string", "description": "YYYY-MM"}}),
    _tool("get_agenda", "Дела на сегодня, просроченные задачи и платежи на ближайшие 7 дней.", {}),
    _tool("compare_spending", "Сравнить траты месяца с обычным уровнем прошлых месяцев на то же число.",
          {"period": {"type": "string", "description": "YYYY-MM"}}),
]


def _date(value) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        raise ValueError(f"неверная дата '{value}', нужен формат YYYY-MM-DD")


def _page(rows: list, render) -> dict:
    return {"total_found": len(rows), "shown": min(len(rows), _LIMIT), "items": [render(r) for r in rows[:_LIMIT]]}


def _category_names(session: Session, user_id: int) -> dict[int, str]:
    return {c.id: c.name for c in session.exec(select(Category).where(Category.user_id == user_id)).all()}


def _scoped(session: Session, model, user: User, args: dict):
    return session.exec(select(model).where(model.user_id == user.id, model.ledger_id == args["_ledger_id"])).all()


def find_transactions(session: Session, user: User, args: dict) -> dict:
    result = _find_transactions(session, user, args)
    dated = args.get("date_from") or args.get("date_to")
    if dated and not result["total_found"]:
        # "mark that the taxi was yesterday": the date named is the new one, so the model
        # searches where the record isn't yet. Show what exists on other days.
        wider = _find_transactions(session, user, {**args, "date_from": None, "date_to": None})
        if wider["total_found"]:
            result["note"] = "За эти даты ничего нет. Ниже совпадения за другие даты."
            result["other_dates"] = wider["items"]
    return result


def _find_transactions(session: Session, user: User, args: dict) -> dict:
    names = _category_names(session, user.id)
    since, until = _date(args.get("date_from")), _date(args.get("date_to"))
    category = (args.get("category_name") or "").strip().lower()
    query = (args.get("query") or "").strip().lower()
    rows = [
        t for t in _scoped(session, Transaction, user, args)
        if (not since or t.date >= since)
        and (not until or t.date <= until)
        and (not args.get("type") or t.type == args["type"])
        and (not category or names.get(t.category_id, "").lower() == category)
        and (not query or query in f"{names.get(t.category_id, '')} {t.description or ''}".lower())
    ]
    rows.sort(key=lambda t: (t.date, t.id), reverse=True)
    result = _page(rows, lambda t: {"id": t.id, "date": str(t.date), "type": t.type, "amount": t.amount,
                                    "category": names.get(t.category_id), "description": t.description})
    result["sum_expense"] = round(sum(t.amount for t in rows if t.type == "expense"), 2)
    result["sum_income"] = round(sum(t.amount for t in rows if t.type == "income"), 2)
    return result


def _note(n: Note) -> dict:
    return {"id": n.id, "title": n.title, "text": n.text[:200], "date": str(n.date) if n.date else None,
            "time": n.time.strftime("%H:%M") if n.time else None, "is_task": n.is_task,
            "status": n.status if n.is_task else None, "priority": n.priority}


def list_notes(session: Session, user: User, args: dict) -> dict:
    since, until = _date(args.get("date_from")), _date(args.get("date_to"))
    query = (args.get("query") or "").strip().lower()
    rows = [
        n for n in _scoped(session, Note, user, args)
        if (not query or query in f"{n.title or ''} {n.text}".lower())
        and (not args.get("only_tasks") or n.is_task)
        and (not args.get("status") or (n.is_task and n.status == args["status"]))
        and (not since or (n.date and n.date >= since))
        and (not until or (n.date and n.date <= until))
    ]
    rows.sort(key=lambda n: n.id, reverse=True)
    return _page(rows, _note)


def list_plans(session: Session, user: User, args: dict) -> dict:
    names = _category_names(session, user.id)
    period = args.get("period") or current_period()
    return {
        "period": period,
        "budgets": [{"category": names.get(b.category_id), "planned_amount": b.planned_amount}
                    for b in _scoped(session, Budget, user, args) if b.period == period],
        "recurring_payments": [
            {"id": p.id, "description": p.description, "amount": p.amount, "type": p.type,
             "day_of_month": p.day_of_month, "category": names.get(p.category_id)}
            for p in _scoped(session, RecurringPlan, user, args) if p.is_active
        ],
        "recurring_tasks": [{"id": r.id, "text": r.text, "recur_type": r.recur_type, "recur_day": r.recur_day}
                            for r in _scoped(session, RecurringTask, user, args) if r.is_active],
    }


def _due(recur_type: str, recur_day: int | None, day: date) -> bool:
    if recur_type == "daily":
        return True
    if recur_type == "weekly":
        return day.isoweekday() == recur_day
    last = ((day.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)).day
    return day.day == min(recur_day or 1, last)


def get_agenda(session: Session, user: User, args: dict) -> dict:
    today = date.today()
    tasks = [n for n in _scoped(session, Note, user, args) if n.is_task and n.status != "done"]
    plans = [p for p in _scoped(session, RecurringPlan, user, args) if p.is_active]
    payments = [
        {"date": str(day), "description": p.description, "amount": p.amount, "type": p.type}
        for day in (today + timedelta(days=i) for i in range(8))
        for p in plans if _due("monthly", p.day_of_month, day)
    ]
    return {
        "today": str(today),
        "tasks_today": [_note(n) for n in tasks if n.date == today][:_LIMIT],
        "tasks_overdue": [_note(n) for n in tasks if n.date and n.date < today][:_LIMIT],
        "tasks_without_date": [_note(n) for n in tasks if not n.date][:_LIMIT],
        "recurring_tasks_today": [r.text for r in _scoped(session, RecurringTask, user, args)
                                  if r.is_active and _due(r.recur_type, r.recur_day, today)],
        "payments_next_7_days": payments[:_LIMIT],
    }


def compare_spending(session: Session, user: User, args: dict) -> dict:
    data = build_spending_comparison(session, user.id, args["_ledger_id"], args.get("period") or current_period())
    return data.model_dump(mode="json", exclude={"current_cumulative", "average_cumulative"})


READ_HANDLERS = {
    "find_transactions": find_transactions,
    "list_notes": list_notes,
    "list_plans": list_plans,
    "get_agenda": get_agenda,
    "compare_spending": compare_spending,
}
