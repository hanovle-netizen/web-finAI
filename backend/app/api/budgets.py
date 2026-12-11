from fastapi import APIRouter, Depends, Query
from sqlmodel import Session, select

from app.api.deps import get_current_user, require_ledger
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import Budget, Category, User
from app.schemas.schemas import PERIOD_PATTERN, BudgetRead, BudgetUpsert

router = APIRouter(prefix="/budgets", tags=["budgets"])


@router.get("", response_model=list[BudgetRead])
def list_budgets(
    ledger_id: int,
    period: str | None = Query(None, pattern=PERIOD_PATTERN),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    query = select(Budget).where(Budget.user_id == user.id, Budget.ledger_id == ledger_id)
    if period:
        query = query.where(Budget.period == period)
    return session.exec(query).all()


@router.post("", response_model=BudgetRead)
def upsert_budget(
    data: BudgetUpsert,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    require_ledger(session, user, data.ledger_id)
    category = session.get(Category, data.category_id)
    if category is None or category.user_id != user.id:
        raise AppError(ErrorCode.CATEGORY_NOT_FOUND)

    existing = session.exec(
        select(Budget).where(
            Budget.user_id == user.id,
            Budget.ledger_id == data.ledger_id,
            Budget.category_id == data.category_id,
            Budget.period == data.period,
        )
    ).first()
    if existing:
        existing.planned_amount = data.planned_amount
        session.add(existing)
        session.commit()
        session.refresh(existing)
        return existing

    budget = Budget(user_id=user.id, **data.model_dump())
    session.add(budget)
    session.commit()
    session.refresh(budget)
    return budget


@router.delete("/{budget_id}")
def delete_budget(
    budget_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    budget = session.get(Budget, budget_id)
    if budget is None or budget.user_id != user.id:
        raise AppError(ErrorCode.BUDGET_NOT_FOUND)
    session.delete(budget)
    session.commit()
    return {"ok": True}
