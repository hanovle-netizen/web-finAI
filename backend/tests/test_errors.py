"""Коды ошибок: формат ответа и соответствие таблицы реестру."""

import os
import tempfile
import unittest
from pathlib import Path

_TMP = tempfile.mkdtemp()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TMP}/test.db")
os.environ.setdefault("SECRET_KEY", "test-secret-key-not-for-production-000")

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402
from sqlmodel import Session, SQLModel, create_engine  # noqa: E402

from app.core.db import get_session  # noqa: E402
from app.core.errors import ErrorCode  # noqa: E402
from app.main import app  # noqa: E402
from scripts.error_codes_doc import PATH, render  # noqa: E402


def make_client() -> TestClient:
    """Клиент на пустой базе в памяти — настоящая finance.db не участвует."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    SQLModel.metadata.create_all(engine)

    def session():
        with Session(engine) as s:
            yield s

    app.dependency_overrides[get_session] = session
    return TestClient(app, raise_server_exceptions=False)


def sign_up(client: TestClient, password: str = "secret-password") -> dict:
    res = client.post("/auth/register", json={"username": "demo", "password": password})
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


class ErrorFormatTest(unittest.TestCase):
    def setUp(self):
        self.client = make_client()
        self.auth = sign_up(self.client)
        self.ledger = self.client.get("/ledgers", headers=self.auth).json()[0]["id"]

    def tearDown(self):
        app.dependency_overrides.clear()

    def check(self, res, code: ErrorCode):
        self.assertEqual(res.status_code, code.status, res.text)
        self.assertEqual(res.json()["code"], code.name)
        self.assertTrue(res.json()["detail"])

    def test_auth_errors(self):
        c = self.client
        self.check(c.get("/ledgers"), ErrorCode.AUTH_REQUIRED)
        self.check(c.get("/ledgers", headers={"Authorization": "Bearer junk"}), ErrorCode.AUTH_TOKEN_INVALID)
        self.check(c.post("/auth/login", data={"username": "demo", "password": "no"}), ErrorCode.AUTH_INVALID_CREDENTIALS)
        self.check(c.post("/auth/register", json={"username": "x", "password": "yyyyyyyyyy"}), ErrorCode.AUTH_REGISTRATION_CLOSED)

    def test_not_found(self):
        c, a = self.client, self.auth
        self.check(c.get("/transactions/999", headers=a), ErrorCode.TRANSACTION_NOT_FOUND)
        self.check(c.delete("/notes/999", headers=a), ErrorCode.NOTE_NOT_FOUND)
        self.check(c.delete("/budgets/999", headers=a), ErrorCode.BUDGET_NOT_FOUND)
        self.check(c.get("/nowhere", headers=a), ErrorCode.ROUTE_NOT_FOUND)
        self.check(c.patch("/ledgers", headers=a), ErrorCode.METHOD_NOT_ALLOWED)

    def test_null_and_bad_month_are_validation_errors(self):
        category = self.client.get("/categories", headers=self.auth).json()[0]
        tx = self.client.post("/transactions", headers=self.auth, json={
            "ledger_id": self.ledger, "amount": 10, "type": category["type"], "category_id": category["id"]}).json()
        for method, url, body in (
            ("put", f"/transactions/{tx['id']}", {"amount": None}),
            ("put", f"/ledgers/{self.ledger}", {"name": None}),
            ("put", f"/categories/{category['id']}", {"name": None}),
            ("post", "/budgets", {"ledger_id": self.ledger, "category_id": category["id"],
                                  "period": "abc", "planned_amount": 1}),
            ("get", f"/stats/summary?ledger_id={self.ledger}&period=2026-13", None),
            ("get", f"/budgets?ledger_id={self.ledger}&period=abc", None),
        ):
            kwargs = {"json": body} if body else {}
            self.check(self.client.request(method, url, headers=self.auth, **kwargs), ErrorCode.VALIDATION_ERROR)
        ok = self.client.put(f"/transactions/{tx['id']}", headers=self.auth, json={"description": None})
        self.assertEqual(ok.status_code, 200, ok.text)

    def test_business_rules(self):
        c, a = self.client, self.auth
        self.check(c.delete(f"/ledgers/{self.ledger}", headers=a), ErrorCode.LEDGER_DEFAULT_DELETE)
        category = c.get("/categories", headers=a).json()[0]["id"]
        self.check(c.delete(f"/categories/{category}", headers=a), ErrorCode.CATEGORY_DEFAULT_DELETE)

    def test_validation_does_not_echo_input(self):
        res = self.client.post("/transactions", headers=self.auth, json={"amount": -5})
        self.check(res, ErrorCode.VALIDATION_ERROR)
        self.assertTrue(all("input" not in e and e["msg"] for e in res.json()["detail"]))

    def test_unhandled_error_hides_details(self):
        def broken():
            raise RuntimeError("secret internals")

        app.dependency_overrides[get_session] = broken
        res = self.client.get("/ledgers", headers=self.auth)
        self.check(res, ErrorCode.INTERNAL_ERROR)
        self.assertNotIn("secret internals", res.text)


class DocTest(unittest.TestCase):
    def test_table_matches_registry(self):
        self.assertEqual(PATH.read_text(encoding="utf-8"), render())


if __name__ == "__main__":
    unittest.main()
