"""Which tools need the user's yes, and how a proposed change is stored and carried out."""
import json
from difflib import get_close_matches

from sqlalchemy import update
from sqlmodel import Session, select

from app.models.models import Budget, Category, ChatMessage, Note, RecurringPlan, RecurringTask, Transaction, User
from app.schemas.schemas import ChatAction
from app.services.stats_service import current_period

# Run at once: they only add new records, and each has an undo button. Anything not listed here
# (and not read-only) has to be confirmed.
AUTO_TOOLS = {"add_transaction", "add_note", "add_recurring_task", "create_category"}
_NOTE_CHANGES = ("new_text", "new_title", "new_date", "new_time", "priority")
_MODELS = {m.__name__: m for m in (Transaction, Note, RecurringPlan, RecurringTask, Budget)}


class ActionError(Exception):
    pass


def _existing_budget(session: Session, user: User, args: dict):
    """The record set_budget would overwrite, or None when it would only create one."""
    wanted = (args.get("category_name") or "").strip()
    categories = session.exec(select(Category).where(Category.user_id == user.id, Category.type == args.get("type"))).all()
    # Same matching as _resolve_category, or a near-miss name would overwrite without asking.
    category = next((c for c in categories if c.name.lower() == wanted.lower()), None)
    if category is None:
        close = get_close_matches(wanted, [c.name for c in categories], n=1, cutoff=0.6)
        category = next((c for c in categories if close and c.name == close[0]), None)
    if category is None:
        return None
    if args.get("day_of_month"):
        description = (args.get("description") or "").strip() or category.name
        query = select(RecurringPlan).where(
            RecurringPlan.user_id == user.id, RecurringPlan.ledger_id == args["_ledger_id"],
            RecurringPlan.category_id == category.id, RecurringPlan.description == description,
        )
    else:
        query = select(Budget).where(
            Budget.user_id == user.id, Budget.ledger_id == args["_ledger_id"],
            Budget.category_id == category.id, Budget.period == (args.get("period") or current_period()),
        )
    return session.exec(query).first()


def needs_confirmation(session: Session, user: User, name: str, args: dict) -> bool:
    if name in AUTO_TOOLS:
        return False
    if name == "set_budget":
        return _existing_budget(session, user, args) is not None
    if name == "edit_note":
        # Ticking a task off is one tap to reverse; rewriting a note is not.
        return not args.get("status") or any(k in args for k in _NOTE_CHANGES)
    return True


def _snapshot(row) -> dict:
    return json.loads(row.model_dump_json())


def _money(value) -> str:
    return f"{float(value):.0f}₽"


def _target(session: Session, user: User, name: str, args: dict):
    """Returns (record, id argument that pins it, human description of the proposed change)."""
    from app.services import ai_agent

    if name in ("edit_transaction", "delete_transaction"):
        tx = ai_agent._find_transaction(session, user, args)
        category = session.get(Category, tx.category_id)
        label = f"{category.name if category else ''} {_money(tx.amount)} от {tx.date}"
        verb = "Удалить операцию" if name == "delete_transaction" else "Изменить операцию"
        return tx, {"transaction_id": tx.id}, f"{verb}: {label}"
    if name in ("edit_note", "delete_note"):
        note = ai_agent._find_note(session, user, args)
        verb = "Удалить" if name == "delete_note" else "Изменить"
        return note, {"note_id": note.id}, f"{verb} {'задачу' if note.is_task else 'заметку'}: {note.text[:80]}"
    if name in ("edit_recurring_plan", "delete_recurring_plan"):
        plan = ai_agent._find_plan(session, user, args)
        verb = "Отключить" if name == "delete_recurring_plan" else "Изменить"
        return plan, {"plan_id": plan.id}, f"{verb} регулярный платёж: {plan.description} {_money(plan.amount)}"
    if name == "delete_recurring_task":
        rule = ai_agent._find_rule(session, user, args)
        return rule, {"rule_id": rule.id}, f"Удалить повторяющуюся задачу: {rule.text[:80]}"
    if name == "set_budget":
        row = _existing_budget(session, user, args)
        old = row.amount if isinstance(row, RecurringPlan) else row.planned_amount
        return row, {}, f"Заменить план «{args['category_name']}»: было {_money(old)}"
    raise ValueError(f"для {name} нет подтверждения")


_NEW_VALUES = {
    "amount": "сумма", "new_amount": "сумма", "planned_amount": "станет", "category_name": "категория",
    "date": "дата", "new_date": "дата", "new_time": "время", "description": "комментарий",
    "new_description": "название", "new_day_of_month": "число месяца", "new_text": "текст",
    "new_title": "заголовок", "status": "статус", "priority": "приоритет",
}


def propose(session: Session, user: User, name: str, args: dict) -> tuple[dict, ChatAction]:
    row, pin, text = _target(session, user, name, args)
    stored = {k: v for k, v in args.items() if not k.startswith("_")}
    stored.update(pin)
    skip = {"category_name"} if name == "set_budget" else set()
    changes = [
        f"{label} → {stored[key] if stored[key] != '' else 'убрать'}"
        for key, label in _NEW_VALUES.items()
        if key in stored and key not in skip and not name.startswith("delete")
    ]
    if changes:
        text += f" ({', '.join(changes)})"
    action = ChatAction(
        type=name, detail=text, pending=True, tool=name, args=stored,
        snapshot={"model": type(row).__name__, "row": _snapshot(row)},
    )
    return {"ok": True, "pending_confirmation": True, "NOT_DONE_YET": text}, action


def describe(actions: list[ChatAction]) -> str:
    """The reply for a message that has (or had) proposals, built from facts only."""
    lines = []
    for a in actions:
        if a.pending:
            lines.append(f"Нужно ваше подтверждение: {a.detail}")
        elif a.cancelled:
            lines.append(f"Отклонено или отменено: {a.detail}")
        else:
            lines.append(f"Сделано: {a.detail}")
    return "\n".join(lines)


def load_actions(message: ChatMessage) -> list[ChatAction]:
    return [ChatAction(**a) for a in json.loads(message.actions_json or "[]")]


def _dump(actions: list[ChatAction]) -> str:
    return json.dumps([a.model_dump() for a in actions], ensure_ascii=False)


def _replace(session: Session, message: ChatMessage, actions: list[ChatAction]) -> bool:
    """Writes the actions only if nobody changed them meanwhile — a double tap loses here."""
    done = session.exec(
        update(ChatMessage)
        .where(ChatMessage.id == message.id, ChatMessage.actions_json == message.actions_json)
        .values(actions_json=_dump(actions), content=describe(actions))
    )
    session.commit()
    session.refresh(message)
    return done.rowcount == 1


def confirm(session: Session, user: User, message: ChatMessage, index: int) -> None:
    from app.services import ai_agent

    actions = load_actions(message)
    action = actions[index]
    if not action.pending:
        raise ActionError("Это действие уже обработано")
    claimed = list(actions)
    claimed[index] = action.model_copy(update={"pending": False, "cancelled": True})
    if not _replace(session, message, claimed):
        raise ActionError("Это действие уже обработано")

    row = session.get(_MODELS[action.snapshot["model"]], action.snapshot["row"]["id"])
    failure = None
    if row is None or row.user_id != user.id or _snapshot(row) != action.snapshot["row"]:
        failure = "запись с тех пор изменилась или удалена"
    else:
        # Arguments come only from what was stored with the message, never from the request.
        args = {**action.args, "_ledger_id": message.ledger_id}
        try:
            _, done = ai_agent.TOOL_HANDLERS[action.tool](session, user, args)
        except (KeyError, ValueError, TypeError) as e:
            session.rollback()
            failure = str(e)
    final = load_actions(message)
    if failure:
        final[index] = final[index].model_copy(update={"detail": f"Не выполнено ({failure}): {action.detail}"})
    else:
        final[index] = done
    _replace(session, message, final)
    if failure:
        raise ActionError(f"Не выполнено: {failure}")


def reject(session: Session, message: ChatMessage, index: int) -> None:
    """Rejects a proposal, or records that a finished action was undone by the client."""
    actions = load_actions(message)
    was_pending = actions[index].pending
    actions[index] = actions[index].model_copy(update={"pending": False, "cancelled": True})
    if was_pending:
        if not _replace(session, message, actions):
            raise ActionError("Это действие уже обработано")
    else:
        message.actions_json = _dump(actions)
        session.add(message)
        session.commit()
        session.refresh(message)
