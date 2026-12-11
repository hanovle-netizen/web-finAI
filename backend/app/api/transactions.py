import csv
import io
from datetime import date

from fastapi import APIRouter, Depends
from fastapi.responses import PlainTextResponse
from sqlmodel import Session, select

from app.api.deps import get_current_user, require_ledger, require_project
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import Category, Ledger, Project, Transaction, User
from app.schemas.schemas import TransactionCreate, TransactionRead, TransactionUpdate

router = APIRouter(prefix="/transactions", tags=["transactions"])


def _validate_category(session: Session, user_id: int, category_id: int, type_: str) -> None:
    category = session.get(Category, category_id)
    if category is None or category.user_id != user_id:
        raise AppError(ErrorCode.CATEGORY_NOT_FOUND)
    if category.type != type_:
        raise AppError(ErrorCode.CATEGORY_TYPE_MISMATCH)


@router.get("", response_model=list[TransactionRead])
def list_transactions(
    ledger_id: int,
    date_from: date | None = None,
    date_to: date | None = None,
    category_id: int | None = None,
    project_id: int | None = None,
    type: str | None = None,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    query = select(Transaction).where(Transaction.user_id == user.id, Transaction.ledger_id == ledger_id)
    if date_from:
        query = query.where(Transaction.date >= date_from)
    if date_to:
        query = query.where(Transaction.date <= date_to)
    if category_id:
        query = query.where(Transaction.category_id == category_id)
    if project_id:
        query = query.where(Transaction.project_id == project_id)
    if type:
        query = query.where(Transaction.type == type)
    return session.exec(query.order_by(Transaction.date.desc(), Transaction.id.desc())).all()


@router.get("/export")
def export_transactions(
    ledger_id: int,
    date_from: date | None = None,
    date_to: date | None = None,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Plain CSV, returned as text — the only way to get money data out of this app that
    otherwise lives solely in finance.db on the VPS. No file-download plumbing on the
    client: the mobile app shows this as text with a copy button."""
    ledger = session.get(Ledger, ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)

    query = select(Transaction).where(Transaction.user_id == user.id, Transaction.ledger_id == ledger_id)
    if date_from:
        query = query.where(Transaction.date >= date_from)
    if date_to:
        query = query.where(Transaction.date <= date_to)
    transactions = session.exec(query.order_by(Transaction.date, Transaction.id)).all()

    categories = {c.id: c for c in session.exec(select(Category).where(Category.user_id == user.id)).all()}
    projects = {p.id: p for p in session.exec(select(Project).where(Project.ledger_id == ledger_id)).all()}

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Дата", "Тип", "Сумма", "Категория", "Проект", "Комментарий"])
    for tx in transactions:
        category = categories.get(tx.category_id)
        project = projects.get(tx.project_id) if tx.project_id else None
        writer.writerow(
            [
                tx.date.isoformat(),
                "Доход" if tx.type == "income" else "Трата",
                f"{tx.amount:.2f}",
                category.name if category else "Без категории",
                project.name if project else "",
                tx.description or "",
            ]
        )
    return PlainTextResponse(buffer.getvalue(), media_type="text/csv")


@router.post("", response_model=TransactionRead)
def create_transaction(
    data: TransactionCreate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    require_ledger(session, user, data.ledger_id)
    require_project(session, user, data.ledger_id, data.project_id)
    _validate_category(session, user.id, data.category_id, data.type)
    tx = Transaction(
        user_id=user.id,
        ledger_id=data.ledger_id,
        category_id=data.category_id,
        project_id=data.project_id,
        amount=data.amount,
        type=data.type,
        date=data.date or date.today(),
        description=data.description,
        source="manual",
    )
    session.add(tx)
    session.commit()
    session.refresh(tx)
    return tx


@router.get("/{tx_id}", response_model=TransactionRead)
def get_transaction(
    tx_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    tx = session.get(Transaction, tx_id)
    if tx is None or tx.user_id != user.id:
        raise AppError(ErrorCode.TRANSACTION_NOT_FOUND)
    return tx


@router.put("/{tx_id}", response_model=TransactionRead)
def update_transaction(
    tx_id: int,
    data: TransactionUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    tx = session.get(Transaction, tx_id)
    if tx is None or tx.user_id != user.id:
        raise AppError(ErrorCode.TRANSACTION_NOT_FOUND)
    updates = data.model_dump(exclude_unset=True)
    if "category_id" in updates:
        _validate_category(session, user.id, updates["category_id"], tx.type)
    if "project_id" in updates:
        require_project(session, user, tx.ledger_id, updates["project_id"])
    for key, value in updates.items():
        setattr(tx, key, value)
    session.add(tx)
    session.commit()
    session.refresh(tx)
    return tx


@router.delete("/{tx_id}")
def delete_transaction(
    tx_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    tx = session.get(Transaction, tx_id)
    if tx is None or tx.user_id != user.id:
        raise AppError(ErrorCode.TRANSACTION_NOT_FOUND)
    session.delete(tx)
    session.commit()
    return {"ok": True}
