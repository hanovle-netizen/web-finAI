"""Run journal and spending limit, against a fake model — nothing is sent anywhere.

    cd backend && venv/bin/python -m unittest discover -s tests -v
"""
import json
import os
import tempfile
import unittest
from types import SimpleNamespace as NS

_TMP = tempfile.mkdtemp(prefix="ft-test-")
# Set before the app is imported: environment variables win over backend/.env, so the real
# database and the real API key are never touched.
os.environ.update(
    SECRET_KEY="test-secret-key-not-for-production-000",
    DATABASE_URL=f"sqlite:///{_TMP}/test.db",
    CHAT_IMAGES_DIR=f"{_TMP}/images",
    KIMI_API_KEY="fake",
    KIMI_BASE_URL="http://127.0.0.1:1/v1",
    KIMI_MODEL="fake-model",
    AI_PRICE_INPUT_RUB="39",
    AI_PRICE_CACHED_RUB="20",
    AI_PRICE_OUTPUT_RUB="155",
    AI_DAILY_LIMIT_RUB="15",
    TINKOFF_API_TOKEN="",
    TINKOFF_ACCOUNT_NUMBER="",
    DEMO_MODE="false",
    CORS_ORIGINS="*",
)

from fastapi.testclient import TestClient  # noqa: E402
from sqlmodel import SQLModel  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.services import ai_agent  # noqa: E402


def response(content="", tool=None, args=None, prompt=1000, cached=400, output=100):
    calls = None
    if tool:
        calls = [NS(id="c1", function=NS(name=tool, arguments=json.dumps(args or {}, ensure_ascii=False)))]
    return NS(
        choices=[NS(message=NS(content=content, tool_calls=calls))],
        usage=NS(prompt_tokens=prompt, completion_tokens=output, prompt_tokens_details=NS(cached_tokens=cached)),
    )


class FakeModel:
    def __init__(self):
        self.queue, self.requests = [], []
        self.chat = NS(completions=NS(create=self.create))

    def create(self, **kwargs):
        self.requests.append(kwargs)
        item = self.queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


COST = (600 * 39 + 400 * 20 + 100 * 155) / 1_000_000


class AgentLogTest(unittest.TestCase):
    def setUp(self):
        SQLModel.metadata.drop_all(engine)
        self.client = TestClient(app, raise_server_exceptions=False)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)
        token = self.client.post("/auth/register", json={"username": "t", "password": "secret123"}).json()
        self.client.headers["Authorization"] = f"Bearer {token['access_token']}"
        self.ledger = self.client.get("/ledgers").json()[0]["id"]
        self.model = ai_agent._client = FakeModel()
        settings.ai_daily_limit_rub = 15

    def say(self, text):
        return self.client.post("/ai/chat", json={"ledger_id": self.ledger, "message": text})

    def add_expense(self):
        self.model.queue += [
            response(tool="add_transaction", args={"amount": 270, "type": "expense", "category_name": "Продукты"}),
            response("Записал."),
        ]
        return self.say("хлеб 270")

    def test_turn_is_journaled_with_cost(self):
        body = self.add_expense().json()
        self.assertEqual(body["actions"][0]["type"], "add_transaction")
        self.assertIsNotNone(body["message_id"])
        run = self.client.get("/ai/runs").json()[0]
        self.assertEqual((run["status"], run["llm_calls"], run["input_tokens"], run["cached_tokens"]), ("ok", 2, 2000, 800))
        self.assertAlmostEqual(run["cost_rub"], 2 * COST)
        call = run["tool_calls"][0]
        self.assertEqual((call["name"], call["ok"]), ("add_transaction", True))
        self.assertNotIn("_ledger_id", call["args_json"])
        usage = self.client.get("/ai/usage").json()
        self.assertAlmostEqual(usage["today_rub"], round(2 * COST, 4))
        self.assertEqual(usage["runs_today"], 1)

    def test_daily_limit_stops_before_the_model_and_is_not_saved(self):
        self.add_expense()
        settings.ai_daily_limit_rub = 0.0001
        asked = len(self.model.requests)
        body = self.say("кофе 100").json()
        self.assertIsNone(body["message_id"])
        self.assertIn("лимит", body["reply"])
        self.assertEqual(len(self.model.requests), asked)
        self.assertEqual(len(self.client.get(f"/ai/history?ledger_id={self.ledger}").json()), 2)

    def test_zero_limit_means_no_limit(self):
        self.add_expense()
        settings.ai_daily_limit_rub = 0
        self.assertIsNotNone(self.add_expense().json()["message_id"])

    def test_model_that_never_calls_a_tool_is_retried_once(self):
        self.model.queue += [response("Записал!"), response("Записал!")]
        body = self.say("хлеб 270").json()
        self.assertIsNone(body["message_id"])
        self.assertEqual(len(self.model.requests), 2)
        self.assertEqual(self.client.get("/ai/runs").json()[0]["status"], "failed")

    def test_provider_error_is_journaled(self):
        self.model.queue.append(RuntimeError("provider down"))
        self.assertEqual(self.say("хлеб 270").status_code, 500)
        run = self.client.get("/ai/runs").json()[0]
        self.assertEqual(run["status"], "error")
        self.assertIn("provider down", run["error"])

    def test_clearing_history_forgets_tool_data_but_keeps_costs(self):
        self.add_expense()
        self.client.delete(f"/ai/history?ledger_id={self.ledger}")
        run = self.client.get("/ai/runs").json()[0]
        self.assertEqual(run["tool_calls"], [])
        self.assertGreater(run["cost_rub"], 0)

    def test_changing_data_stays_at_the_end_of_the_prompt(self):
        self.add_expense()
        prompt = self.model.requests[0]["messages"][0]["content"]
        self.assertTrue(prompt.startswith("Тебя зовут Арги"))
        self.assertGreater(prompt.index("Сегодняшняя дата"), prompt.index("После выполнения инструментов"))
        self.assertIn("Существующие категории расходов", prompt)

    def test_endpoints_need_a_token(self):
        del self.client.headers["Authorization"]
        self.assertEqual(self.client.get("/ai/usage").status_code, 401)
        self.assertEqual(self.client.get("/ai/runs").status_code, 401)


if __name__ == "__main__":
    unittest.main()
