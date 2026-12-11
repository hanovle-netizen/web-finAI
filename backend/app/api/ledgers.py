from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.api.deps import get_current_user
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.services.agent_log import forget_tool_calls
from app.services.chat_images import delete_ledger_images
from app.models.models import (
    BankOperation,
    Budget,
    ChatMessage,
    Ledger,
    LedgerMemory,
    Note,
    Project,
    RecurringPlan,
    RecurringTask,
    Transaction,
    User,
)
from app.schemas.schemas import (
    LedgerContents,
    LedgerCreate,
    LedgerMemoryRead,
    LedgerMemoryUpdate,
    LedgerRead,
    LedgerUpdate,
)

router = APIRouter(prefix="/ledgers", tags=["ledgers"])

LEDGER_ICON = {"personal": "🏠", "business": "💼"}

# Everything that hangs off a ledger — deleting one has to take all of it, or the rows
# stay in the database forever with a dead ledger_id, invisible and unreachable from the UI.
LEDGER_CHILDREN = (BankOperation, Transaction, Note, Budget, RecurringPlan, RecurringTask, Project, ChatMessage, LedgerMemory)


@router.get("", response_model=list[LedgerRead])
def list_ledgers(
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return session.exec(select(Ledger).where(Ledger.user_id == user.id).order_by(Ledger.is_default.desc())).all()


@router.post("", response_model=LedgerRead)
def create_ledger(
    data: LedgerCreate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    ledger = Ledger(user_id=user.id, name=data.name, kind=data.kind)
    session.add(ledger)
    session.commit()
    session.refresh(ledger)
    return ledger


@router.put("/{ledger_id}", response_model=LedgerRead)
def update_ledger(
    ledger_id: int,
    data: LedgerUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    ledger = _get_ledger_or_404(session, user, ledger_id)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(ledger, key, value)
    session.add(ledger)
    session.commit()
    session.refresh(ledger)
    return ledger


def _get_ledger_or_404(session: Session, user: User, ledger_id: int) -> Ledger:
    ledger = session.get(Ledger, ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)
    return ledger


def _count(session: Session, model, ledger_id: int) -> int:
    return len(session.exec(select(model).where(model.ledger_id == ledger_id)).all())


@router.get("/{ledger_id}/contents", response_model=LedgerContents)
def ledger_contents(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    _get_ledger_or_404(session, user, ledger_id)
    return LedgerContents(
        transactions=_count(session, Transaction, ledger_id),
        notes=_count(session, Note, ledger_id),
        budgets=_count(session, Budget, ledger_id),
        recurring_plans=_count(session, RecurringPlan, ledger_id),
        recurring_tasks=_count(session, RecurringTask, ledger_id),
        projects=_count(session, Project, ledger_id),
        chat_messages=_count(session, ChatMessage, ledger_id),
    )


@router.delete("/{ledger_id}")
def delete_ledger(
    ledger_id: int,
    force: bool = False,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    ledger = _get_ledger_or_404(session, user, ledger_id)
    if ledger.is_default:
        raise AppError(ErrorCode.LEDGER_DEFAULT_DELETE)

    contents = ledger_contents(ledger_id, session, user)
    if contents.total > 0 and not force:
        raise AppError(
            ErrorCode.LEDGER_NOT_EMPTY,
            (
                f"В разделе есть данные: операций — {contents.transactions}, заметок — {contents.notes}, "
                f"планов — {contents.budgets}, регулярных платежей — {contents.recurring_plans}, "
                f"повторяющихся задач — {contents.recurring_tasks}, "
                f"проектов — {contents.projects}, сообщений в чате — {contents.chat_messages}. "
                "Удаление вместе с ними нужно подтвердить."
            ),
        )

    for model in LEDGER_CHILDREN:
        for row in session.exec(select(model).where(model.ledger_id == ledger_id)).all():
            session.delete(row)
    forget_tool_calls(session, ledger_id)
    session.delete(ledger)
    session.commit()
    delete_ledger_images(ledger_id)
    return {"ok": True}


@router.get("/{ledger_id}/memory", response_model=LedgerMemoryRead)
def get_ledger_memory(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    _get_ledger_or_404(session, user, ledger_id)
    memory = session.exec(select(LedgerMemory).where(LedgerMemory.ledger_id == ledger_id)).first()
    if memory is None:
        return LedgerMemoryRead(summary="", updated_at=datetime.now(timezone.utc))
    return LedgerMemoryRead(summary=memory.summary, updated_at=memory.updated_at)


@router.put("/{ledger_id}/memory", response_model=LedgerMemoryRead)
def update_ledger_memory(
    ledger_id: int,
    data: LedgerMemoryUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    _get_ledger_or_404(session, user, ledger_id)
    memory = session.exec(select(LedgerMemory).where(LedgerMemory.ledger_id == ledger_id)).first()
    if memory is None:
        memory = LedgerMemory(user_id=user.id, ledger_id=ledger_id, summary=data.summary)
    else:
        memory.summary = data.summary
    memory.updated_at = datetime.now(timezone.utc)
    session.add(memory)
    session.commit()
    session.refresh(memory)
    return LedgerMemoryRead(summary=memory.summary, updated_at=memory.updated_at)


@router.delete("/{ledger_id}/memory")
def clear_ledger_memory(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    _get_ledger_or_404(session, user, ledger_id)
    memory = session.exec(select(LedgerMemory).where(LedgerMemory.ledger_id == ledger_id)).first()
    total_messages = len(
        session.exec(select(ChatMessage).where(ChatMessage.ledger_id == ledger_id)).all()
    )
    if memory:
        memory.summary = ""
        # Don't re-summarize everything said before the clear — only new messages from here on.
        memory.message_count_at_last_summary = total_messages
        session.add(memory)
        session.commit()
    return {"ok": True}
