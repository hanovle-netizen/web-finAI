"""Расчёты: сводка, баланс по дням, дыры в бюджете и сравнение с прошлыми месяцами."""

import unittest
from unittest.mock import patch

from sqlmodel import Session

from support import ApiCase, fixed_date

from app.core.db import get_session
from app.main import app
from app.models.models import Category
from app.services import stats_service


class StatsCase(ApiCase):
    def today(self, year, month, day):
        patcher = patch.object(stats_service, "date", fixed_date(year, month, day))
        patcher.start()
        self.addCleanup(patcher.stop)

    def stats(self, name, period="2026-03"):
        params = {"ledger_id": self.ledger}
        if period:
            params["period"] = period
        return self.get(f"/stats/{name}", **params)

    def budget(self, category, amount, period="2026-03"):
        body = {"ledger_id": self.ledger, "category_id": category, "period": period, "planned_amount": amount}
        return self.post("/budgets", body)

    def plan(self, category, amount, description):
        body = {"ledger_id": self.ledger, "category_id": category, "amount": amount, "day_of_month": 1}
        return self.post("/recurring-plans", {**body, "description": description})


class SummaryTest(StatsCase):
    def test_totals_plans_and_projects(self):
        site = self.post("/projects", {"ledger_id": self.ledger, "name": "Сайт"})["id"]
        flat = self.post("/projects", {"ledger_id": self.ledger, "name": "Квартира"})["id"]
        self.tx(1000, "income", project_id=site)
        self.tx(300, project_id=site)
        self.tx(150.5, project_id=flat)
        self.tx(999, day="2026-04-01")
        self.budget(self.food, 900)
        self.plan(self.food, 100, "не должен перебить бюджет")
        self.plan(self.transport, 200, "проездной")
        self.plan(self.transport, 50, "самокат")

        data = self.stats("summary")

        self.assertEqual((data["total_income"], data["total_expense"], data["balance"]), (1000, 450.5, 549.5))
        rows = {r["category_id"]: r for r in data["by_category"]}
        self.assertEqual((rows[self.food]["planned"], rows[self.food]["actual"]), (900, 450.5))
        self.assertEqual(rows[self.food]["percent_used"], 50.1)
        self.assertEqual((rows[self.transport]["planned"], rows[self.transport]["actual"]), (250, 0))
        self.assertIsNone(rows[self.salary]["percent_used"])
        self.assertEqual(
            [(p["project_name"], p["actual"]) for p in data["by_project"]], [("Сайт", 700), ("Квартира", -150.5)]
        )

    def test_money_of_a_vanished_category_is_not_lost(self):
        category = self.post("/categories", {"name": "Временная", "type": "expense"})["id"]
        self.tx(70, category=category)
        session = next(app.dependency_overrides[get_session]())
        self.assertIsInstance(session, Session)
        session.delete(session.get(Category, category))
        session.commit()
        row = self.stats("summary")["by_category"][0]
        self.assertEqual((row["category_name"], row["actual"], row["type"]), ("Без категории", 70, "expense"))

    def test_current_month_is_the_default(self):
        self.today(2026, 3, 14)
        self.assertEqual(self.stats("summary", period=None)["period"], "2026-03")


class TimeseriesTest(StatsCase):
    def test_balance_starts_from_earlier_money(self):
        self.tx(1000, "income", day="2026-02-10")
        self.tx(100, day="2026-02-20")
        self.tx(50, day="2026-03-02")
        self.tx(500, "income", day="2026-03-03")
        points = self.stats("timeseries")
        self.assertEqual(len(points), 31)
        self.assertEqual([p["balance"] for p in points[:4]], [900, 850, 1350, 1350])
        self.assertEqual((points[1]["expense"], points[2]["income"]), (50, 500))


class BudgetHolesTest(StatsCase):
    def holes(self, period="2026-03"):
        return {h["category_id"]: h for h in self.stats("budget-holes", period)["holes"]}

    def test_over_budget_no_plan_and_projection(self):
        self.today(2026, 3, 10)
        cafe = self.post("/categories", {"name": "Кофе", "type": "expense"})["id"]
        calm = self.post("/categories", {"name": "Спокойная", "type": "expense"})["id"]
        self.budget(self.food, 100)
        self.tx(150)
        self.tx(40, category=self.transport)
        self.budget(cafe, 300)
        self.tx(200, category=cafe)
        self.budget(calm, 1000)
        self.tx(100, category=calm)
        self.budget(self.salary, 50000)

        holes = self.holes()

        self.assertEqual(holes[self.food]["severity"], "over_budget")
        self.assertEqual(holes[self.transport]["severity"], "no_budget_set")
        self.assertEqual(holes[cafe]["severity"], "projected_overspend")
        self.assertEqual(holes[cafe]["projected_month_end"], 620)
        self.assertNotIn(calm, holes)
        self.assertNotIn(self.salary, holes)  # в начале месяца зарплата ещё не обязана прийти
        order = [h["severity"] for h in self.stats("budget-holes")["holes"]]
        self.assertEqual(order, ["over_budget", "projected_overspend", "no_budget_set"])

    def test_missing_income_shows_up_late_in_the_month(self):
        self.today(2026, 3, 30)
        self.budget(self.salary, 50000)
        self.tx(1000, "income")
        self.assertEqual(self.holes()[self.salary]["severity"], "income_shortfall")

    def test_finished_and_future_months_have_no_projection(self):
        self.today(2026, 3, 10)
        for period in ("2026-02", "2026-04"):
            self.budget(self.food, 100, period)
            self.tx(90, day=f"{period}-05")
            self.assertEqual(self.holes(period), {})


class SpendingComparisonTest(StatsCase):
    def test_compares_with_average_to_the_same_day(self):
        self.today(2026, 3, 10)
        self.tx(100, day="2026-01-05")
        self.tx(300, day="2026-02-05")
        self.tx(1000, day="2026-02-20")  # после десятого числа: в сравнение «на то же число» не входит
        self.tx(40, day="2026-02-07", category=self.transport)
        self.tx(500, day="2026-03-02")
        self.tx(999, "income", day="2026-03-02")

        data = self.stats("spending-comparison")

        self.assertEqual((data["day"], data["days_in_month"], data["months_compared"]), (10, 31, 2))
        self.assertEqual((data["spent_to_date"], data["average_to_date"], data["diff"]), (500, 220, 280))
        self.assertEqual(len(data["current_cumulative"]), 10)
        self.assertEqual(len(data["average_cumulative"]), 31)
        self.assertEqual([r["category_id"] for r in data["above"]], [self.food])
        self.assertEqual([(r["category_id"], r["diff"]) for r in data["below"]], [(self.transport, -20)])

    def test_no_history_means_no_average(self):
        self.today(2026, 1, 10)
        data = self.stats("spending-comparison", "2026-01")
        self.assertEqual((data["months_compared"], data["average_cumulative"], data["spent_to_date"]), (0, [], 0))


if __name__ == "__main__":
    unittest.main()
