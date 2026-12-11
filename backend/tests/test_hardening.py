"""Проверки владельца, входа и настроек запуска."""

import unittest

from test_errors import make_client, sign_up  # настраивает временную базу

from app.core import rate_limit
from app.core.config import Settings, check_settings, settings
from app.core.errors import ErrorCode
from app.main import app


class HardeningTest(unittest.TestCase):
    def setUp(self):
        rate_limit._failures.clear()
        self.client = make_client()
        self.auth = sign_up(self.client)
        self.ledger = self.get("/ledgers")[0]["id"]
        categories = self.get("/categories")
        self.expense = next(c["id"] for c in categories if c["type"] == "expense")
        self.income = next(c["id"] for c in categories if c["type"] == "income")

    def tearDown(self):
        app.dependency_overrides.clear()
        rate_limit._failures.clear()

    def get(self, url):
        return self.client.get(url, headers=self.auth).json()

    def post(self, url, body):
        return self.client.post(url, json=body, headers=self.auth)

    def check(self, res, code: ErrorCode):
        self.assertEqual((res.status_code, res.json().get("code")), (code.status, code.name), res.text)

    def test_foreign_ledger_is_rejected_everywhere(self):
        base = {"ledger_id": 999, "category_id": self.expense}
        for url, body in [
            ("/transactions", {**base, "amount": 10, "type": "expense"}),
            ("/budgets", {**base, "period": "2026-12", "planned_amount": 10}),
            ("/recurring-plans", {**base, "amount": 10, "day_of_month": 1}),
            ("/notes", {"ledger_id": 999, "text": "x"}),
            ("/recurring-tasks", {"ledger_id": 999, "text": "x", "recur_type": "daily"}),
        ]:
            self.check(self.post(url, body), ErrorCode.LEDGER_NOT_FOUND)

    def test_project_must_belong_to_the_same_ledger(self):
        other = self.post("/ledgers", {"name": "ИП", "kind": "business"}).json()["id"]
        project = self.post("/projects", {"ledger_id": other, "name": "p"}).json()["id"]
        body = {"ledger_id": self.ledger, "category_id": self.expense, "amount": 10, "type": "expense"}
        self.check(self.post("/transactions", {**body, "project_id": project}), ErrorCode.PROJECT_NOT_FOUND)
        tx = self.post("/transactions", body).json()["id"]
        res = self.client.put(f"/transactions/{tx}", json={"project_id": project}, headers=self.auth)
        self.check(res, ErrorCode.PROJECT_NOT_FOUND)

    def test_plan_category_must_match_type(self):
        plan = self.post(
            "/recurring-plans",
            {"ledger_id": self.ledger, "category_id": self.expense, "amount": 10, "day_of_month": 1},
        ).json()["id"]
        for category, code in [(self.income, ErrorCode.CATEGORY_TYPE_MISMATCH), (999, ErrorCode.CATEGORY_NOT_FOUND)]:
            res = self.client.put(f"/recurring-plans/{plan}", json={"category_id": category}, headers=self.auth)
            self.check(res, code)

    def test_login_is_blocked_after_failures(self):
        for _ in range(rate_limit.MAX_FAILURES):
            self.client.post("/auth/login", data={"username": "demo", "password": "no"})
        res = self.client.post("/auth/login", data={"username": "demo", "password": "secret-password"})
        self.check(res, ErrorCode.AUTH_TOO_MANY_ATTEMPTS)

    def test_short_password_is_rejected(self):
        res = self.post("/auth/change-password", {"current_password": "secret-password", "new_password": "1"})
        self.check(res, ErrorCode.VALIDATION_ERROR)

    def test_demo_password_cannot_change(self):
        settings.demo_mode = True
        try:
            res = self.post("/auth/change-password", {"current_password": "secret-password", "new_password": "another-pass"})
            self.check(res, ErrorCode.AUTH_DEMO_READONLY)
        finally:
            settings.demo_mode = False

    def test_history_limit_is_capped(self):
        res = self.client.get(f"/ai/history?ledger_id={self.ledger}&limit=100000", headers=self.auth)
        self.check(res, ErrorCode.VALIDATION_ERROR)

    def test_default_secret_stops_startup(self):
        with self.assertRaises(RuntimeError):
            check_settings(Settings(_env_file=None, secret_key="change-me-to-a-random-secret"))
        check_settings(Settings(_env_file=None, secret_key="x" * 32))


class LedgerDeleteTest(unittest.TestCase):
    def test_bank_operations_go_with_the_ledger(self):
        from app.api.ledgers import LEDGER_CHILDREN
        from app.models.models import BankOperation

        self.assertIn(BankOperation, LEDGER_CHILDREN)


if __name__ == "__main__":
    unittest.main()
