from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.api.deps import get_current_user
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import Budget, Category, RecurringPlan, Transaction, User
from app.schemas.schemas import CategoryCreate, CategoryRead, CategoryUpdate, CategoryUsage

router = APIRouter(prefix="/categories", tags=["categories"])


def _usage(session: Session, category_id: int) -> CategoryUsage:
    return CategoryUsage(
        transactions=len(session.exec(select(Transaction).where(Transaction.category_id == category_id)).all()),
        budgets=len(session.exec(select(Budget).where(Budget.category_id == category_id)).all()),
        recurring_plans=len(
            session.exec(select(RecurringPlan).where(RecurringPlan.category_id == category_id)).all()
        ),
    )


@router.get("", response_model=list[CategoryRead])
def list_categories(
    type: str | None = None,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    query = select(Category).where(Category.user_id == user.id)
    if type:
        query = query.where(Category.type == type)
    return session.exec(query.order_by(Category.name)).all()


@router.post("", response_model=CategoryRead)
def create_category(
    data: CategoryCreate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    category = Category(user_id=user.id, **data.model_dump())
    session.add(category)
    session.commit()
    session.refresh(category)
    return category


@router.put("/{category_id}", response_model=CategoryRead)
def update_category(
    category_id: int,
    data: CategoryUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    category = session.get(Category, category_id)
    if category is None or category.user_id != user.id:
        raise AppError(ErrorCode.CATEGORY_NOT_FOUND)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(category, key, value)
    session.add(category)
    session.commit()
    session.refresh(category)
    return category


@router.get("/{category_id}/usage", response_model=CategoryUsage)
def category_usage(
    category_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    category = session.get(Category, category_id)
    if category is None or category.user_id != user.id:
        raise AppError(ErrorCode.CATEGORY_NOT_FOUND)
    return _usage(session, category_id)


@router.delete("/{category_id}")
def delete_category(
    category_id: int,
    move_to: int | None = None,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    category = session.get(Category, category_id)
    if category is None or category.user_id != user.id:
        raise AppError(ErrorCode.CATEGORY_NOT_FOUND)
    if category.is_default:
        raise AppError(ErrorCode.CATEGORY_DEFAULT_DELETE)

    usage = _usage(session, category_id)
    if usage.total > 0 and move_to is None:
        raise AppError(
            ErrorCode.CATEGORY_IN_USE,
            (
                f"В категории есть данные: операций — {usage.transactions}, планов — {usage.budgets}, "
                f"регулярных платежей — {usage.recurring_plans}. Выбери категорию для переноса."
            ),
        )

    if move_to is not None and usage.total > 0:
        target = session.get(Category, move_to)
        if target is None or target.user_id != user.id:
            raise AppError(ErrorCode.CATEGORY_TARGET_NOT_FOUND)
        if target.id == category.id:
            raise AppError(ErrorCode.CATEGORY_MOVE_TO_SELF)
        if target.type != category.type:
            raise AppError(ErrorCode.CATEGORY_MOVE_TYPE_MISMATCH)

        for tx in session.exec(select(Transaction).where(Transaction.category_id == category_id)).all():
            tx.category_id = target.id
            session.add(tx)

        # Budget is unique per (ledger, category, period) — two rows for the same key would
        # make one of them invisible in stats, so merge the planned amounts instead of moving.
        for budget in session.exec(select(Budget).where(Budget.category_id == category_id)).all():
            existing = session.exec(
                select(Budget).where(
                    Budget.user_id == user.id,
                    Budget.ledger_id == budget.ledger_id,
                    Budget.category_id == target.id,
                    Budget.period == budget.period,
                )
            ).first()
            if existing:
                existing.planned_amount += budget.planned_amount
                session.add(existing)
                session.delete(budget)
            else:
                budget.category_id = target.id
                session.add(budget)

        # Recurring plans are summed per category in stats, so duplicates are harmless here.
        for plan in session.exec(select(RecurringPlan).where(RecurringPlan.category_id == category_id)).all():
            plan.category_id = target.id
            session.add(plan)

    session.delete(category)
    session.commit()
    return {"ok": True}
