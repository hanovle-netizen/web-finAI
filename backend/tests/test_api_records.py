"""Вход, операции, категории, бюджеты, регулярные платежи, проекты и разделы."""

import csv
import io
import unittest

from support import ApiCase

from app.core.errors import ErrorCode


class AuthTest(ApiCase):
    def test_second_registration_is_closed(self):
        res = self.client.post("/auth/register", json={"username": "two", "password": "secret-password"})
        self.assertError(res, ErrorCode.AUTH_REGISTRATION_CLOSED)

    def test_login_returns_a_working_token(self):
        res = self.client.post("/auth/login", data={"username": "demo", "password": "secret-password"})
        self.assertEqual(res.status_code, 200, res.text)
        token = res.json()["access_token"]
        ledgers = self.client.get("/ledgers", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(ledgers.status_code, 200)

    def test_wrong_password_and_bad_token(self):
        res = self.client.post("/auth/login", data={"username": "demo", "password": "wrong"})
        self.assertError(res, ErrorCode.AUTH_INVALID_CREDENTIALS)
        res = self.client.get("/ledgers", headers={"Authorization": "Bearer nonsense"})
        self.assertError(res, ErrorCode.AUTH_TOKEN_INVALID)

    def test_change_password(self):
        body = {"current_password": "wrong-password", "new_password": "another-pass"}
        self.assertError(self.client.post("/auth/change-password", json=body), ErrorCode.AUTH_WRONG_PASSWORD)
        self.post("/auth/change-password", {**body, "current_password": "secret-password"})
        res = self.client.post("/auth/login", data={"username": "demo", "password": "another-pass"})
        self.assertEqual(res.status_code, 200, res.text)

    def test_health(self):
        self.assertEqual(self.get("/health"), {"status": "ok"})


class TransactionTest(ApiCase):
    def test_create_read_update_delete(self):
        tx = self.tx(270, description="хлеб")
        self.assertEqual((tx["amount"], tx["source"], tx["date"]), (270, "manual", "2026-03-10"))
        self.assertEqual(self.get(f"/transactions/{tx['id']}")["description"], "хлеб")
        changed = self.put(f"/transactions/{tx['id']}", {"amount": 300, "category_id": self.transport})
        self.assertEqual((changed["amount"], changed["category_id"]), (300, self.transport))
        self.delete(f"/transactions/{tx['id']}")
        self.assertError(self.client.get(f"/transactions/{tx['id']}"), ErrorCode.TRANSACTION_NOT_FOUND)

    def test_missing_record_is_reported_by_every_method(self):
        self.assertError(self.client.put("/transactions/999", json={"amount": 1}), ErrorCode.TRANSACTION_NOT_FOUND)
        self.assertError(self.client.delete("/transactions/999"), ErrorCode.TRANSACTION_NOT_FOUND)

    def test_category_must_exist_and_match_the_type(self):
        body = {"ledger_id": self.ledger, "amount": 1, "type": "expense"}
        res = self.client.post("/transactions", json={**body, "category_id": 999})
        self.assertError(res, ErrorCode.CATEGORY_NOT_FOUND)
        res = self.client.post("/transactions", json={**body, "category_id": self.salary})
        self.assertError(res, ErrorCode.CATEGORY_TYPE_MISMATCH)

    def test_filters(self):
        project = self.post("/projects", {"ledger_id": self.ledger, "name": "Ремонт"})["id"]
        self.tx(10, day="2026-02-28")
        self.tx(20, day="2026-03-01", project_id=project)
        self.tx(30, day="2026-03-31", category=self.transport)
        self.tx(40, "income", day="2026-04-01")

        def amounts(**params):
            return [t["amount"] for t in self.get("/transactions", ledger_id=self.ledger, **params)]

        self.assertEqual(amounts(), [40, 30, 20, 10])
        self.assertEqual(amounts(date_from="2026-03-01", date_to="2026-03-31"), [30, 20])
        self.assertEqual(amounts(category_id=self.transport), [30])
        self.assertEqual(amounts(project_id=project), [20])
        self.assertEqual(amounts(type="income"), [40])

    def test_csv_export(self):
        project = self.post("/projects", {"ledger_id": self.ledger, "name": "Дом"})["id"]
        self.tx(1500, "income", day="2026-03-02")
        self.tx(99.5, day="2026-03-05", project_id=project, description='с запятой, и "кавычками"')
        self.tx(1, day="2026-04-01")
        res = self.client.get(
            "/transactions/export", params={"ledger_id": self.ledger, "date_from": "2026-03-01", "date_to": "2026-03-31"}
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertTrue(res.headers["content-type"].startswith("text/csv"))
        self.assertEqual(
            list(csv.reader(io.StringIO(res.text))),
            [
                ["Дата", "Тип", "Сумма", "Категория", "Проект", "Комментарий"],
                ["2026-03-02", "Доход", "1500.00", "Зарплата", "", ""],
                ["2026-03-05", "Трата", "99.50", "Продукты", "Дом", 'с запятой, и "кавычками"'],
            ],
        )

    def test_export_of_unknown_ledger(self):
        res = self.client.get("/transactions/export", params={"ledger_id": 999})
        self.assertError(res, ErrorCode.LEDGER_NOT_FOUND)


class CategoryTest(ApiCase):
    def create(self, name="Книги", type="expense"):
        return self.post("/categories", {"name": name, "type": type})

    def test_list_create_rename(self):
        category = self.create()
        self.assertEqual((category["icon"], category["is_default"]), ("money", False))
        renamed = self.put(f"/categories/{category['id']}", {"name": "Комиксы", "color": "#000000"})
        self.assertEqual((renamed["name"], renamed["color"]), ("Комиксы", "#000000"))
        incomes = self.get("/categories", type="income")
        self.assertTrue(incomes)
        self.assertEqual({c["type"] for c in incomes}, {"income"})

    def test_default_category_stays(self):
        self.assertError(self.client.delete(f"/categories/{self.food}"), ErrorCode.CATEGORY_DEFAULT_DELETE)

    def test_missing_category(self):
        for res in (
            self.client.put("/categories/999", json={"name": "x"}),
            self.client.get("/categories/999/usage"),
            self.client.delete("/categories/999"),
        ):
            self.assertError(res, ErrorCode.CATEGORY_NOT_FOUND)

    def test_empty_category_is_deleted_at_once(self):
        category = self.create()["id"]
        self.delete(f"/categories/{category}")
        self.assertNotIn(category, [c["id"] for c in self.get("/categories")])

    def test_used_category_needs_a_valid_target(self):
        category = self.create()["id"]
        self.tx(10, category=category)
        url = f"/categories/{category}"
        self.assertError(self.client.delete(url), ErrorCode.CATEGORY_IN_USE)
        for target, code in [
            (999, ErrorCode.CATEGORY_TARGET_NOT_FOUND),
            (category, ErrorCode.CATEGORY_MOVE_TO_SELF),
            (self.salary, ErrorCode.CATEGORY_MOVE_TYPE_MISMATCH),
        ]:
            self.assertError(self.client.delete(url, params={"move_to": target}), code)

    def test_moving_merges_budgets_of_the_same_month(self):
        category = self.create()["id"]
        self.tx(10, category=category)
        budget = {"ledger_id": self.ledger, "planned_amount": 100}
        self.post("/budgets", {**budget, "category_id": category, "period": "2026-03"})
        self.post("/budgets", {**budget, "category_id": category, "period": "2026-04"})
        self.post("/budgets", {**budget, "category_id": self.food, "period": "2026-03"})
        self.post(
            "/recurring-plans",
            {"ledger_id": self.ledger, "category_id": category, "amount": 5, "day_of_month": 1},
        )
        self.assertEqual(
            self.get(f"/categories/{category}/usage"), {"transactions": 1, "budgets": 2, "recurring_plans": 1}
        )

        self.delete(f"/categories/{category}", move_to=self.food)

        budgets = self.get("/budgets", ledger_id=self.ledger)
        self.assertEqual(
            sorted((b["period"], b["category_id"], b["planned_amount"]) for b in budgets),
            [("2026-03", self.food, 200), ("2026-04", self.food, 100)],
        )
        self.assertEqual(self.get("/transactions", ledger_id=self.ledger)[0]["category_id"], self.food)
        self.assertEqual(self.get("/recurring-plans", ledger_id=self.ledger)[0]["category_id"], self.food)


class BudgetTest(ApiCase):
    def body(self, amount=100, **extra):
        return {
            "ledger_id": self.ledger,
            "category_id": self.food,
            "period": "2026-03",
            "planned_amount": amount,
            **extra,
        }

    def test_second_write_replaces_the_amount(self):
        first = self.post("/budgets", self.body(100))
        second = self.post("/budgets", self.body(250))
        self.assertEqual((second["id"], second["planned_amount"]), (first["id"], 250))
        self.assertEqual(len(self.get("/budgets", ledger_id=self.ledger, period="2026-03")), 1)
        self.assertEqual(self.get("/budgets", ledger_id=self.ledger, period="2026-04"), [])

    def test_delete_and_errors(self):
        budget = self.post("/budgets", self.body())["id"]
        self.delete(f"/budgets/{budget}")
        self.assertError(self.client.delete(f"/budgets/{budget}"), ErrorCode.BUDGET_NOT_FOUND)
        res = self.client.post("/budgets", json=self.body(category_id=999))
        self.assertError(res, ErrorCode.CATEGORY_NOT_FOUND)
        res = self.client.post("/budgets", json=self.body(period="2026-13"))
        self.assertError(res, ErrorCode.VALIDATION_ERROR)


class RecurringPlanTest(ApiCase):
    def body(self, **extra):
        return {"ledger_id": self.ledger, "category_id": self.food, "amount": 500, "day_of_month": 5, **extra}

    def test_same_category_and_name_update_one_plan(self):
        first = self.post("/recurring-plans", self.body())
        self.assertEqual((first["description"], first["type"]), ("Продукты", "expense"))
        second = self.post("/recurring-plans", self.body(amount=700))
        self.assertEqual((second["id"], second["amount"]), (first["id"], 700))
        self.post("/recurring-plans", self.body(description="Доставка"))
        self.assertEqual(len(self.get("/recurring-plans", ledger_id=self.ledger)), 2)

    def test_edit_delete_and_restore(self):
        plan = self.post("/recurring-plans", self.body())["id"]
        changed = self.put(f"/recurring-plans/{plan}", {"day_of_month": 20, "category_id": self.transport})
        self.assertEqual((changed["day_of_month"], changed["category_id"]), (20, self.transport))
        self.delete(f"/recurring-plans/{plan}")
        self.assertEqual(self.get("/recurring-plans", ledger_id=self.ledger), [])
        self.put(f"/recurring-plans/{plan}", {"is_active": True})
        self.assertEqual(len(self.get("/recurring-plans", ledger_id=self.ledger)), 1)

    def test_missing_things(self):
        res = self.client.post("/recurring-plans", json=self.body(category_id=999))
        self.assertError(res, ErrorCode.CATEGORY_NOT_FOUND)
        self.assertError(self.client.put("/recurring-plans/999", json={"amount": 1}), ErrorCode.PLAN_NOT_FOUND)
        self.assertError(self.client.delete("/recurring-plans/999"), ErrorCode.PLAN_NOT_FOUND)


class ProjectTest(ApiCase):
    def test_lifecycle(self):
        project = self.post("/projects", {"ledger_id": self.ledger, "name": "Сайт"})["id"]
        self.assertEqual(self.put(f"/projects/{project}", {"name": "Лендинг"})["name"], "Лендинг")
        self.delete(f"/projects/{project}")
        self.assertEqual(self.get("/projects", ledger_id=self.ledger), [])

    def test_errors(self):
        res = self.client.post("/projects", json={"ledger_id": 999, "name": "x"})
        self.assertError(res, ErrorCode.LEDGER_NOT_FOUND)
        self.assertError(self.client.put("/projects/999", json={"name": "x"}), ErrorCode.PROJECT_NOT_FOUND)
        self.assertError(self.client.delete("/projects/999"), ErrorCode.PROJECT_NOT_FOUND)


class LedgerTest(ApiCase):
    def test_create_and_rename(self):
        ledger = self.new_ledger()
        self.assertEqual(self.put(f"/ledgers/{ledger}", {"name": "Дело"})["name"], "Дело")
        self.assertEqual([x["is_default"] for x in self.get("/ledgers")], [True, False])
        self.assertError(self.client.put("/ledgers/999", json={"name": "x"}), ErrorCode.LEDGER_NOT_FOUND)

    def test_default_ledger_stays(self):
        self.assertError(self.client.delete(f"/ledgers/{self.ledger}"), ErrorCode.LEDGER_DEFAULT_DELETE)

    def test_full_ledger_is_deleted_only_with_force(self):
        ledger = self.new_ledger()
        self.post(
            "/transactions",
            {"ledger_id": ledger, "category_id": self.food, "amount": 5, "type": "expense"},
        )
        self.post("/notes", {"ledger_id": ledger, "text": "заметка"})
        self.put(f"/ledgers/{ledger}/memory", {"summary": "помни"})
        contents = self.get(f"/ledgers/{ledger}/contents")
        self.assertEqual((contents["transactions"], contents["notes"]), (1, 1))
        self.assertError(self.client.delete(f"/ledgers/{ledger}"), ErrorCode.LEDGER_NOT_EMPTY)

        self.delete(f"/ledgers/{ledger}", force=True)

        self.assertEqual([x["id"] for x in self.get("/ledgers")], [self.ledger])
        self.assertEqual(self.get("/transactions", ledger_id=ledger), [])
        self.assertEqual(self.get("/notes", ledger_id=ledger), [])

    def test_memory_is_read_written_and_cleared(self):
        url = f"/ledgers/{self.ledger}/memory"
        self.assertEqual(self.get(url)["summary"], "")
        self.assertEqual(self.put(url, {"summary": "кофе — это кафе"})["summary"], "кофе — это кафе")
        self.assertEqual(self.put(url, {"summary": "новое"})["summary"], "новое")
        self.delete(url)
        self.assertEqual(self.get(url)["summary"], "")


if __name__ == "__main__":
    unittest.main()
