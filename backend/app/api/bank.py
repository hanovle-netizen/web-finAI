from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.api.deps import get_current_user, require_project
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import BankOperation, Category, Ledger, Transaction, User
from app.schemas.schemas import BankOperationConfirm, BankOperationRead, BankSyncResult
from app.services.tinkoff_client import TinkoffApiError, fetch_statement, normalize_operation

router = APIRouter(prefix="/bank", tags=["bank"])


def _get_ledger_or_404(session: Session, user: User, ledger_id: int) -> Ledger:
    ledger = session.get(Ledger, ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)
    return ledger


@router.post("/sync", response_model=BankSyncResult)
def sync_bank(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    _get_ledger_or_404(session, user, ledger_id)

    last = session.exec(
        select(BankOperation)
        .where(BankOperation.ledger_id == ledger_id)
        .order_by(BankOperation.date.desc())
    ).first()
    # Small overlap so an operation posted right around the last sync isn't missed.
    date_from = (last.date - timedelta(days=2)) if last else (date.today() - timedelta(days=30))

    try:
        raw_ops = fetch_statement(date_from)
    except TinkoffApiError as e:
        raise AppError(ErrorCode.BANK_UNAVAILABLE, str(e))

    known_ids = set(
        session.exec(select(BankOperation.external_id).where(BankOperation.ledger_id == ledger_id)).all()
    )
    added = 0
    for raw in raw_ops:
        norm = normalize_operation(raw)
        if not norm["external_id"] or norm["external_id"] in known_ids or not norm["date"]:
            continue
        try:
            op_date = datetime.fromisoformat(str(norm["date"]).replace("Z", "+00:00")).date()
        except ValueError:
            continue
        session.add(
            BankOperation(
                user_id=user.id,
                ledger_id=ledger_id,
                external_id=norm["external_id"],
                date=op_date,
                amount=norm["amount"],
                type=norm["type"],
                counterparty=norm["counterparty"],
                purpose=norm["purpose"],
            )
        )
        known_ids.add(norm["external_id"])
        added += 1
    session.commit()

    pending = session.exec(
        select(BankOperation)
        .where(BankOperation.ledger_id == ledger_id, BankOperation.status == "pending")
        .order_by(BankOperation.date.desc())
    ).all()
    return BankSyncResult(fetched=len(raw_ops), added=added, pending=pending)


@router.get("/pending", response_model=list[BankOperationRead])
def list_pending(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    _get_ledger_or_404(session, user, ledger_id)
    return session.exec(
        select(BankOperation)
        .where(BankOperation.ledger_id == ledger_id, BankOperation.status == "pending")
        .order_by(BankOperation.date.desc())
    ).all()


@router.post("/operations/{op_id}/confirm", response_model=BankOperationRead)
def confirm_operation(
    op_id: int,
    data: BankOperationConfirm,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    op = session.get(BankOperation, op_id)
    if op is None or op.user_id != user.id:
        raise AppError(ErrorCode.BANK_OPERATION_NOT_FOUND)
    if op.status != "pending":
        raise AppError(ErrorCode.BANK_OPERATION_PROCESSED)
    category = session.get(Category, data.category_id)
    if category is None or category.user_id != user.id or category.type != op.type:
        raise AppError(ErrorCode.BANK_CATEGORY_MISMATCH)

    require_project(session, user, op.ledger_id, data.project_id)
    tx = Transaction(
        user_id=user.id,
        ledger_id=op.ledger_id,
        category_id=data.category_id,
        project_id=data.project_id,
        amount=op.amount,
        type=op.type,
        date=op.date,
        description=data.description or op.purpose or op.counterparty,
        source="bank",
    )
    session.add(tx)
    session.commit()
    session.refresh(tx)

    op.status = "imported"
    op.transaction_id = tx.id
    session.add(op)
    session.commit()
    session.refresh(op)
    return op


@router.post("/operations/{op_id}/skip", response_model=BankOperationRead)
def skip_operation(
    op_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    op = session.get(BankOperation, op_id)
    if op is None or op.user_id != user.id:
        raise AppError(ErrorCode.BANK_OPERATION_NOT_FOUND)
    if op.status != "pending":
        raise AppError(ErrorCode.BANK_OPERATION_PROCESSED)
    op.status = "skipped"
    session.add(op)
    session.commit()
    session.refresh(op)
    return op
