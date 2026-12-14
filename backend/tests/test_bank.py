"""Банковская выписка: клиент на подменённом HTTP и разбор операций перед записью."""

import unittest
from datetime import date
from unittest.mock import patch

import httpx

from support import ApiCase

from app.api import bank
from app.core.config import settings
from app.core.errors import ErrorCode
from app.services import tinkoff_client


class TinkoffClientTest(unittest.TestCase):
    def setUp(self):
        for name, value in (("tinkoff_api_token", "test-token"), ("tinkoff_account_number", "40802")):
            patcher = patch.object(settings, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.requests = []

    def serve(self, *responses):
        queue = list(responses)

        def handle(request):
            self.requests.append(request)
            return queue.pop(0)

        real = httpx.Client
        patcher = patch.object(
            tinkoff_client.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handle), **kw)
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_follows_the_cursor(self):
        self.serve(
            httpx.Response(200, json={"operations": [{"id": 1}], "nextCursor": "abc"}),
            httpx.Response(200, json={"items": [{"id": 2}]}),
        )
        found = tinkoff_client.fetch_statement(date(2026, 3, 1), date(2026, 3, 31))
        self.assertEqual(found, [{"id": 1}, {"id": 2}])
        first, second = (r.url.params for r in self.requests)
        self.assertEqual((first["accountNumber"], first["from"]), ("40802", "2026-03-01T00:00:00+00:00"))
        self.assertEqual(first["to"], "2026-03-31T00:00:00+00:00")
        self.assertNotIn("cursor", first)
        self.assertEqual(second["cursor"], "abc")
        self.assertEqual(self.requests[0].headers["Authorization"], "Bearer test-token")

    def test_bank_refusal_is_an_error(self):
        self.serve(httpx.Response(403, text="нет доступа"))
        with self.assertRaisesRegex(tinkoff_client.TinkoffApiError, "403"):
            tinkoff_client.fetch_statement(date(2026, 3, 1))

    def test_needs_token_and_account(self):
        with patch.object(settings, "tinkoff_api_token", ""):
            with self.assertRaises(tinkoff_client.TinkoffApiError):
                tinkoff_client.fetch_statement(date(2026, 3, 1))

    def test_normalize(self):
        income = tinkoff_client.normalize_operation(
            {"operationId": "a", "credit": "150.5", "debit": "", "docDate": "2026-03-01", "payerName": "ООО"}
        )
        self.assertEqual((income["type"], income["amount"], income["counterparty"]), ("income", 150.5, "ООО"))
        expense = tinkoff_client.normalize_operation(
            {"id": 7, "debitAmount": 30, "chargeDate": "2026-03-02", "description": "связь"}
        )
        self.assertEqual((expense["external_id"], expense["type"], expense["amount"]), ("7", "expense", 30))
        self.assertEqual((expense["date"], expense["purpose"]), ("2026-03-02", "связь"))


STATEMENT = [
    {"operationId": "in", "credit": 1000, "docDate": "2026-03-02T10:00:00Z", "payPurpose": "оплата счёта"},
    {"operationId": "out", "debit": 250, "docDate": "2026-03-03", "payeeName": "Такси"},
    {"operationId": "out", "debit": 250, "docDate": "2026-03-03"},  # повтор
    {"operationId": "no-date", "debit": 1},
    {"operationId": "bad-date", "debit": 1, "docDate": "вчера"},
    {"debit": 1, "docDate": "2026-03-03"},  # без идентификатора
]


class BankApiTest(ApiCase):
    def sync(self, statement=STATEMENT):
        with patch.object(bank, "fetch_statement", return_value=statement) as fetch:
            data = self.post(f"/bank/sync?ledger_id={self.ledger}")
        return data, fetch

    def test_sync_adds_each_operation_once(self):
        data, fetch = self.sync()
        self.assertEqual((data["fetched"], data["added"], len(data["pending"])), (6, 2, 2))
        self.assertEqual([p["amount"] for p in data["pending"]], [250, 1000])  # новые сверху
        again, fetch = self.sync()
        self.assertEqual(again["added"], 0)
        self.assertEqual(fetch.call_args.args[0], date(2026, 3, 1))  # последняя операция минус два дня

    def test_confirm_creates_a_transaction_once(self):
        income = self.sync()[0]["pending"][1]
        url = f"/bank/operations/{income['id']}/confirm"
        res = self.client.post(url, json={"category_id": self.food})
        self.assertError(res, ErrorCode.BANK_CATEGORY_MISMATCH)

        done = self.post(url, {"category_id": self.salary})

        self.assertEqual(done["status"], "imported")
        tx = self.get(f"/transactions/{done['transaction_id']}")
        self.assertEqual((tx["amount"], tx["source"], tx["description"]), (1000, "bank", "оплата счёта"))
        self.assertEqual((tx["date"], tx["type"]), ("2026-03-02", "income"))
        res = self.client.post(url, json={"category_id": self.salary})
        self.assertError(res, ErrorCode.BANK_OPERATION_PROCESSED)
        self.assertEqual(len(self.get("/bank/pending", ledger_id=self.ledger)), 1)

    def test_skip(self):
        operation = self.sync()[0]["pending"][0]["id"]
        self.assertEqual(self.post(f"/bank/operations/{operation}/skip")["status"], "skipped")
        res = self.client.post(f"/bank/operations/{operation}/skip")
        self.assertError(res, ErrorCode.BANK_OPERATION_PROCESSED)
        self.assertEqual(self.get("/transactions", ledger_id=self.ledger), [])

    def test_errors(self):
        with patch.object(bank, "fetch_statement", side_effect=tinkoff_client.TinkoffApiError("банк молчит")):
            res = self.client.post("/bank/sync", params={"ledger_id": self.ledger})
        self.assertError(res, ErrorCode.BANK_UNAVAILABLE)
        self.assertIn("банк молчит", res.json()["detail"])
        self.assertError(self.client.get("/bank/pending", params={"ledger_id": 999}), ErrorCode.LEDGER_NOT_FOUND)
        for res in (
            self.client.post("/bank/operations/999/confirm", json={"category_id": self.food}),
            self.client.post("/bank/operations/999/skip"),
        ):
            self.assertError(res, ErrorCode.BANK_OPERATION_NOT_FOUND)


if __name__ == "__main__":
    unittest.main()
