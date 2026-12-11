import calendar
from datetime import date
from collections import defaultdict

from sqlmodel import Session, select

from app.models.models import Budget, Category, Project, RecurringPlan, Transaction
from app.schemas.schemas import (
    BudgetHole,
    BudgetHolesResponse,
    CategoryStat,
    ProjectStat,
    SpendingCategoryCompare,
    SpendingComparison,
    SummaryResponse,
    TimeseriesPoint,
)


def current_period() -> str:
    today = date.today()
    return f"{today.year:04d}-{today.month:02d}"


def period_bounds(period: str) -> tuple[date, date]:
    year, month = (int(part) for part in period.split("-"))
    first = date(year, month, 1)
    last_day = calendar.monthrange(year, month)[1]
    last = date(year, month, last_day)
    return first, last


def build_summary(session: Session, user_id: int, ledger_id: int, period: str) -> SummaryResponse:
    first, last = period_bounds(period)
    categories = session.exec(select(Category).where(Category.user_id == user_id)).all()
    cat_by_id = {c.id: c for c in categories}

    transactions = session.exec(
        select(Transaction).where(
            Transaction.user_id == user_id,
            Transaction.ledger_id == ledger_id,
            Transaction.date >= first,
            Transaction.date <= last,
        )
    ).all()

    budgets = session.exec(
        select(Budget).where(Budget.user_id == user_id, Budget.ledger_id == ledger_id, Budget.period == period)
    ).all()
    planned_by_cat = {b.category_id: b.planned_amount for b in budgets}

    # Recurring plans (e.g. "зарплата 10000 каждое 10 число") act as the default plan for
    # any period that has no explicit Budget override — several plans can share a category
    # (e.g. Netflix + домашний интернет both under "Подписки"), so sum them per category first.
    recurring = session.exec(
        select(RecurringPlan).where(
            RecurringPlan.user_id == user_id,
            RecurringPlan.ledger_id == ledger_id,
            RecurringPlan.is_active == True,  # noqa: E712
        )
    ).all()
    recurring_sum_by_cat: dict[int, float] = defaultdict(float)
    for r in recurring:
        recurring_sum_by_cat[r.category_id] += r.amount
    for cid, amount in recurring_sum_by_cat.items():
        planned_by_cat.setdefault(cid, amount)

    actual_by_cat: dict[int, float] = defaultdict(float)
    actual_by_project: dict[int, float] = defaultdict(float)
    # Type of each category as seen in the data — the only way to classify a category
    # that no longer exists (deleted while its transactions stayed).
    type_by_cat: dict[int, str] = {}
    total_income = 0.0
    total_expense = 0.0
    for tx in transactions:
        actual_by_cat[tx.category_id] += tx.amount
        type_by_cat.setdefault(tx.category_id, tx.type)
        if tx.project_id:
            # Net profit per project: income positive, expense negative — matches how
            # the overall balance (total_income - total_expense) is computed.
            actual_by_project[tx.project_id] += tx.amount if tx.type == "income" else -tx.amount
        if tx.type == "income":
            total_income += tx.amount
        else:
            total_expense += tx.amount

    cat_ids = set(actual_by_cat) | set(planned_by_cat)
    by_category: list[CategoryStat] = []
    for cid in cat_ids:
        cat = cat_by_id.get(cid)
        planned = planned_by_cat.get(cid, 0.0)
        actual = actual_by_cat.get(cid, 0.0)
        percent = round(actual / planned * 100, 1) if planned > 0 else None
        if cat is None:
            # The category was deleted but its money is real — showing it as "Без категории"
            # keeps the breakdown adding up to total_income/total_expense instead of
            # silently dropping the amount out of the report.
            type_ = type_by_cat.get(cid)
            if type_ is None:
                continue
            name, icon, color = "Без категории", "other", "#B2BEC3"
        else:
            type_, name, icon, color = cat.type, cat.name, cat.icon, cat.color
        by_category.append(
            CategoryStat(
                category_id=cid,
                category_name=name,
                type=type_,
                icon=icon,
                color=color,
                planned=planned,
                actual=actual,
                diff=round(planned - actual, 2),
                percent_used=percent,
            )
        )
    by_category.sort(key=lambda c: c.actual, reverse=True)

    by_project: list[ProjectStat] = []
    if actual_by_project:
        projects = session.exec(select(Project).where(Project.id.in_(actual_by_project.keys()))).all()
        proj_by_id = {p.id: p for p in projects}
        for pid, amount in actual_by_project.items():
            project = proj_by_id.get(pid)
            if project is None:
                continue
            by_project.append(ProjectStat(project_id=pid, project_name=project.name, actual=round(amount, 2)))
        by_project.sort(key=lambda p: p.actual, reverse=True)

    return SummaryResponse(
        period=period,
        total_income=round(total_income, 2),
        total_expense=round(total_expense, 2),
        balance=round(total_income - total_expense, 2),
        by_category=by_category,
        by_project=by_project,
    )


def build_timeseries(session: Session, user_id: int, ledger_id: int, period: str) -> list[TimeseriesPoint]:
    first, last = period_bounds(period)

    # Opening balance = everything that happened before this period, so the running
    # line is a real account-balance trajectory rather than a curve that resets to
    # zero every month (which reads as a dip into the red even when the account never
    # actually went negative — it's just that income tends to land later in the month
    # than expenses do).
    prior = session.exec(
        select(Transaction).where(
            Transaction.user_id == user_id,
            Transaction.ledger_id == ledger_id,
            Transaction.date < first,
        )
    ).all()
    running = sum(t.amount if t.type == "income" else -t.amount for t in prior)

    transactions = session.exec(
        select(Transaction).where(
            Transaction.user_id == user_id,
            Transaction.ledger_id == ledger_id,
            Transaction.date >= first,
            Transaction.date <= last,
        )
    ).all()

    by_day: dict[date, dict[str, float]] = defaultdict(lambda: {"income": 0.0, "expense": 0.0})
    for tx in transactions:
        by_day[tx.date][tx.type] += tx.amount

    points = []
    day_count = (last - first).days + 1
    for i in range(day_count):
        d = date.fromordinal(first.toordinal() + i)
        vals = by_day.get(d, {"income": 0.0, "expense": 0.0})
        running += vals["income"] - vals["expense"]
        points.append(
            TimeseriesPoint(
                date=d,
                income=round(vals["income"], 2),
                expense=round(vals["expense"], 2),
                balance=round(running, 2),
            )
        )
    return points


def build_budget_holes(session: Session, user_id: int, ledger_id: int, period: str) -> BudgetHolesResponse:
    summary = build_summary(session, user_id, ledger_id, period)
    first, last = period_bounds(period)
    today = date.today()

    days_in_month = (last - first).days + 1
    if today < first:
        days_elapsed = 0
    elif today > last:
        days_elapsed = days_in_month
    else:
        days_elapsed = (today - first).days + 1

    holes: list[BudgetHole] = []
    categories = session.exec(select(Category).where(Category.user_id == user_id)).all()
    expense_categories = {c.id: c for c in categories if c.type == "expense"}

    stat_by_cat = {s.category_id: s for s in summary.by_category}

    for cid, cat in expense_categories.items():
        stat = stat_by_cat.get(cid)
        actual = stat.actual if stat else 0.0
        planned = stat.planned if stat else 0.0

        if planned <= 0:
            if actual > 0:
                holes.append(
                    BudgetHole(
                        category_id=cid,
                        category_name=cat.name,
                        icon=cat.icon,
                        severity="no_budget_set",
                        planned=0,
                        actual=round(actual, 2),
                        message=(
                            f"«{cat.name}»: потрачено {actual:.0f}, но план на эту категорию не задан"
                        ),
                    )
                )
            continue

        if actual > planned:
            holes.append(
                BudgetHole(
                    category_id=cid,
                    category_name=cat.name,
                    icon=cat.icon,
                    severity="over_budget",
                    planned=planned,
                    actual=round(actual, 2),
                    message=(
                        f"«{cat.name}»: перерасход на {actual - planned:.0f} "
                        f"(план {planned:.0f}, факт {actual:.0f})"
                    ),
                )
            )
            continue

        if days_elapsed > 0 and days_elapsed < days_in_month:
            daily_rate = actual / days_elapsed
            projected = daily_rate * days_in_month
            if projected > planned * 1.05:
                holes.append(
                    BudgetHole(
                        category_id=cid,
                        category_name=cat.name,
                        icon=cat.icon,
                        severity="projected_overspend",
                        planned=planned,
                        actual=round(actual, 2),
                        projected_month_end=round(projected, 2),
                        message=(
                            f"«{cat.name}»: при таком темпе к концу месяца будет потрачено "
                            f"~{projected:.0f} при плане {planned:.0f}"
                        ),
                    )
                )

    # Income shortfall: only worth flagging once most of the month has passed — early on,
    # "зарплата ещё не пришла" is just normal, not a hole.
    income_categories = {c.id: c for c in categories if c.type == "income"}
    if days_in_month > 0 and days_elapsed / days_in_month >= 0.8:
        for cid, cat in income_categories.items():
            stat = stat_by_cat.get(cid)
            planned = stat.planned if stat else 0.0
            actual = stat.actual if stat else 0.0
            if planned > 0 and actual < planned * 0.9:
                holes.append(
                    BudgetHole(
                        category_id=cid,
                        category_name=cat.name,
                        icon=cat.icon,
                        severity="income_shortfall",
                        planned=planned,
                        actual=round(actual, 2),
                        message=(
                            f"«{cat.name}»: ожидался доход {planned:.0f}, "
                            f"пока получено {actual:.0f} — месяц почти закончился"
                        ),
                    )
                )

    holes.sort(
        key=lambda h: {
            "over_budget": 0,
            "income_shortfall": 1,
            "projected_overspend": 2,
            "no_budget_set": 3,
        }[h.severity]
    )

    return BudgetHolesResponse(
        period=period,
        holes=holes,
        projected_balance=summary.balance,
    )


def build_spending_comparison(
    session: Session, user_id: int, ledger_id: int, period: str, lookback: int = 3
) -> SpendingComparison:
    """This month's spending up to today vs. the average of the previous `lookback` months
    up to the same day — a cumulative curve plus a per-category above/below breakdown."""
    first, last = period_bounds(period)
    days_in_month = last.day
    today = date.today()
    day = min(today.day, days_in_month) if first <= today <= last else days_in_month

    year, month = first.year, first.month
    prev_firsts: list[date] = []
    for _ in range(lookback):
        month -= 1
        if month == 0:
            year, month = year - 1, 12
        prev_firsts.append(date(year, month, 1))

    txs = session.exec(
        select(Transaction).where(
            Transaction.user_id == user_id,
            Transaction.ledger_id == ledger_id,
            Transaction.type == "expense",
            Transaction.date >= prev_firsts[-1],
            Transaction.date <= last,
        )
    ).all()

    def daily(month_first: date) -> dict[int, list[float]]:
        """{category_id: per-day totals, index 0 = day 1} for one month."""
        n = calendar.monthrange(month_first.year, month_first.month)[1]
        out: dict[int, list[float]] = defaultdict(lambda: [0.0] * n)
        for tx in txs:
            if tx.date.year == month_first.year and tx.date.month == month_first.month:
                out[tx.category_id][tx.date.day - 1] += tx.amount
        return out

    def cumulative(per_day: list[float], length: int) -> list[float]:
        total, out = 0.0, []
        for i in range(length):
            total += per_day[i] if i < len(per_day) else 0.0
            out.append(round(total, 2))
        return out

    cur = daily(first)
    cur_total_by_day = [sum(c[i] for c in cur.values()) if cur else 0.0 for i in range(days_in_month)]
    current_cum = cumulative(cur_total_by_day, day)

    # Only months that actually have expenses count — a month with no data would drag the
    # average to zero and make everything look "above average".
    baseline = [(m, daily(m)) for m in prev_firsts]
    baseline = [(m, d) for m, d in baseline if d]
    average_cum = [0.0] * days_in_month
    avg_by_cat: dict[int, float] = defaultdict(float)
    for m, d in baseline:
        n = calendar.monthrange(m.year, m.month)[1]
        total_by_day = [sum(c[i] for c in d.values()) for i in range(n)]
        cum = cumulative(total_by_day, days_in_month)
        for i in range(days_in_month):
            average_cum[i] += cum[i] / len(baseline)
        for cid, per_day in d.items():
            avg_by_cat[cid] += sum(per_day[:day]) / len(baseline)
    average_cum = [round(v, 2) for v in average_cum]

    cat_ids = set(avg_by_cat) | set(cur)
    cats = {c.id: c for c in session.exec(select(Category).where(Category.user_id == user_id)).all()}
    rows: list[SpendingCategoryCompare] = []
    for cid in cat_ids:
        actual = round(sum(cur[cid][:day]), 2) if cid in cur else 0.0
        average = round(avg_by_cat.get(cid, 0.0), 2)
        if actual == 0 and average == 0:
            continue
        cat = cats.get(cid)
        rows.append(
            SpendingCategoryCompare(
                category_id=cid,
                category_name=cat.name if cat else "Без категории",
                icon=cat.icon if cat else "",
                color=cat.color if cat else "#9E9E9E",
                actual=actual,
                average=average,
                diff=round(actual - average, 2),
            )
        )

    spent = current_cum[-1] if current_cum else 0.0
    avg_to_date = average_cum[day - 1] if baseline else 0.0
    return SpendingComparison(
        period=period,
        day=day,
        days_in_month=days_in_month,
        spent_to_date=spent,
        average_to_date=avg_to_date,
        diff=round(spent - avg_to_date, 2),
        months_compared=len(baseline),
        current_cumulative=current_cum,
        average_cumulative=average_cum if baseline else [],
        below=sorted((r for r in rows if r.diff < 0), key=lambda r: r.diff),
        above=sorted((r for r in rows if r.diff > 0), key=lambda r: -r.diff),
    )
