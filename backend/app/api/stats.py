from fastapi import APIRouter, Depends, Query
from sqlmodel import Session

from app.api.deps import get_current_user
from app.core.db import get_session
from app.models.models import User
from app.schemas.schemas import PERIOD_PATTERN, BudgetHolesResponse, SpendingComparison, SummaryResponse, TimeseriesPoint
from app.services.stats_service import (
    build_budget_holes,
    build_spending_comparison,
    build_summary,
    build_timeseries,
    current_period,
)

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("/summary", response_model=SummaryResponse)
def summary(
    ledger_id: int,
    period: str | None = Query(None, pattern=PERIOD_PATTERN),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return build_summary(session, user.id, ledger_id, period or current_period())


@router.get("/timeseries", response_model=list[TimeseriesPoint])
def timeseries(
    ledger_id: int,
    period: str | None = Query(None, pattern=PERIOD_PATTERN),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return build_timeseries(session, user.id, ledger_id, period or current_period())


@router.get("/spending-comparison", response_model=SpendingComparison)
def spending_comparison(
    ledger_id: int,
    period: str | None = Query(None, pattern=PERIOD_PATTERN),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return build_spending_comparison(session, user.id, ledger_id, period or current_period())


@router.get("/budget-holes", response_model=BudgetHolesResponse)
def budget_holes(
    ledger_id: int,
    period: str | None = Query(None, pattern=PERIOD_PATTERN),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return build_budget_holes(session, user.id, ledger_id, period or current_period())
