from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.api.deps import get_current_user, require_ledger
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import Category, RecurringPlan, User
from app.schemas.schemas import RecurringPlanRead, RecurringPlanUpdate, RecurringPlanUpsert

router = APIRouter(prefix="/recurring-plans", tags=["recurring-plans"])


@router.get("", response_model=list[RecurringPlanRead])
def list_recurring_plans(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return session.exec(
        select(RecurringPlan).where(
            RecurringPlan.user_id == user.id,
            RecurringPlan.ledger_id == ledger_id,
            RecurringPlan.is_active == True,  # noqa: E712
        )
    ).all()


@router.post("", response_model=RecurringPlanRead)
def upsert_recurring_plan(
    data: RecurringPlanUpsert,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    require_ledger(session, user, data.ledger_id)
    category = session.get(Category, data.category_id)
    if category is None or category.user_id != user.id:
        raise AppError(ErrorCode.CATEGORY_NOT_FOUND)

    description = (data.description or "").strip() or category.name
    existing = session.exec(
        select(RecurringPlan).where(
            RecurringPlan.user_id == user.id,
            RecurringPlan.ledger_id == data.ledger_id,
            RecurringPlan.category_id == category.id,
            RecurringPlan.description == description,
        )
    ).first()
    if existing:
        existing.amount = data.amount
        existing.day_of_month = data.day_of_month
        existing.is_active = True
        session.add(existing)
        plan = existing
    else:
        plan = RecurringPlan(
            user_id=user.id,
            ledger_id=data.ledger_id,
            category_id=category.id,
            type=category.type,
            amount=data.amount,
            day_of_month=data.day_of_month,
            description=description,
        )
        session.add(plan)
    session.commit()
    session.refresh(plan)
    return plan


@router.put("/{plan_id}", response_model=RecurringPlanRead)
def update_recurring_plan(
    plan_id: int,
    data: RecurringPlanUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Edits a plan directly by id — unlike the upsert-by-(category, description) endpoint
    used by the chat agent, this can't accidentally spawn a duplicate when the description
    itself is what's being changed."""
    plan = session.get(RecurringPlan, plan_id)
    if plan is None or plan.user_id != user.id:
        raise AppError(ErrorCode.PLAN_NOT_FOUND)
    updates = data.model_dump(exclude_unset=True)
    if "category_id" in updates:
        category = session.get(Category, updates["category_id"])
        if category is None or category.user_id != user.id:
            raise AppError(ErrorCode.CATEGORY_NOT_FOUND)
        if category.type != plan.type:
            raise AppError(ErrorCode.CATEGORY_TYPE_MISMATCH)
    for key, value in updates.items():
        setattr(plan, key, value)
    session.add(plan)
    session.commit()
    session.refresh(plan)
    return plan


@router.delete("/{plan_id}")
def delete_recurring_plan(
    plan_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    plan = session.get(RecurringPlan, plan_id)
    if plan is None or plan.user_id != user.id:
        raise AppError(ErrorCode.PLAN_NOT_FOUND)
    plan.is_active = False
    session.add(plan)
    session.commit()
    return {"ok": True}
