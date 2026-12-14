"""Общая основа тестов API: пустая база в памяти, свой пользователь и помощники запросов."""

import unittest
from datetime import date

import test_agent_log  # noqa: F401  первым: задаёт окружение с временной базой и фиктивными ключами
from test_errors import make_client, sign_up

from app.core import rate_limit
from app.core.errors import ErrorCode
from app.main import app


def fixed_date(year: int, month: int, day: int) -> type[date]:
    """Класс date с заданным «сегодня» — для подмены в модуле, который считает от текущего дня."""

    class Fixed(date):
        @classmethod
        def today(cls):
            return cls(year, month, day)

    return Fixed


class ApiCase(unittest.TestCase):
    def setUp(self):
        rate_limit._failures.clear()
        self.client = make_client()
        self.addCleanup(app.dependency_overrides.clear)
        self.client.headers.update(sign_up(self.client))
        self.ledger = self.get("/ledgers")[0]["id"]
        categories = {c["name"]: c["id"] for c in self.get("/categories")}
        self.food = categories["Продукты"]
        self.transport = categories["Транспорт"]
        self.salary = categories["Зарплата"]

    def get(self, url, **params):
        res = self.client.get(url, params=params)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def post(self, url, body=None):
        res = self.client.post(url, json=body)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def put(self, url, body):
        res = self.client.put(url, json=body)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def delete(self, url, **params):
        res = self.client.delete(url, params=params)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def assertError(self, res, code: ErrorCode):
        self.assertEqual((res.status_code, res.json().get("code")), (code.status, code.name), res.text)

    def tx(self, amount=100, type="expense", category=None, day="2026-03-10", **extra):
        category = category or (self.salary if type == "income" else self.food)
        body = {"ledger_id": self.ledger, "category_id": category, "amount": amount, "type": type, "date": day}
        return self.post("/transactions", {**body, **extra})

    def new_ledger(self, name="ИП"):
        return self.post("/ledgers", {"name": name, "kind": "business"})["id"]
