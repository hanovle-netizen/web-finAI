from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.api.deps import get_current_user, require_ledger
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import Note, RecurringTask, User
from app.schemas.schemas import (
    NoteRead,
    RecurringTaskCreate,
    RecurringTaskMaterialize,
    RecurringTaskRead,
    RecurringTaskUpdate,
)

router = APIRouter(prefix="/recurring-tasks", tags=["recurring-tasks"])


@router.get("", response_model=list[RecurringTaskRead])
def list_recurring_tasks(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return session.exec(
        select(RecurringTask).where(
            RecurringTask.user_id == user.id,
            RecurringTask.ledger_id == ledger_id,
            RecurringTask.is_active == True,  # noqa: E712
        )
    ).all()


@router.post("", response_model=RecurringTaskRead)
def create_recurring_task(
    data: RecurringTaskCreate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    require_ledger(session, user, data.ledger_id)
    rule = RecurringTask(
        user_id=user.id,
        ledger_id=data.ledger_id,
        text=data.text,
        title=data.title,
        priority=data.priority,
        recur_type=data.recur_type,
        recur_day=data.recur_day,
    )
    session.add(rule)
    session.commit()
    session.refresh(rule)
    return rule


@router.put("/{rule_id}", response_model=RecurringTaskRead)
def update_recurring_task(
    rule_id: int,
    data: RecurringTaskUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    rule = session.get(RecurringTask, rule_id)
    if rule is None or rule.user_id != user.id:
        raise AppError(ErrorCode.RECURRING_TASK_NOT_FOUND)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(rule, key, value)
    session.add(rule)
    session.commit()
    session.refresh(rule)
    return rule


@router.delete("/{rule_id}")
def delete_recurring_task(
    rule_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    rule = session.get(RecurringTask, rule_id)
    if rule is None or rule.user_id != user.id:
        raise AppError(ErrorCode.RECURRING_TASK_NOT_FOUND)
    rule.is_active = False
    session.add(rule)
    session.commit()
    return {"ok": True}


@router.post("/{rule_id}/materialize", response_model=NoteRead)
def materialize_recurring_task(
    rule_id: int,
    data: RecurringTaskMaterialize,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Idempotent: a given (rule, date) pair always maps to at most one Note, so tapping
    the checkbox in the calendar twice on the same day never creates a duplicate."""
    rule = session.get(RecurringTask, rule_id)
    if rule is None or rule.user_id != user.id:
        raise AppError(ErrorCode.RECURRING_TASK_NOT_FOUND)

    existing = session.exec(
        select(Note).where(Note.recurring_task_id == rule.id, Note.date == data.date)
    ).first()
    if existing:
        if data.status:
            existing.status = data.status
            session.add(existing)
            session.commit()
            session.refresh(existing)
        return existing

    note = Note(
        user_id=user.id,
        ledger_id=rule.ledger_id,
        text=rule.text,
        title=rule.title,
        date=data.date,
        is_task=True,
        status=data.status or "todo",
        priority=rule.priority,
        recurring_task_id=rule.id,
    )
    session.add(note)
    session.commit()
    session.refresh(note)
    return note
