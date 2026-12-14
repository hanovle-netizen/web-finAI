"""Инструменты ассистента: что они делают с данными. Вместо модели — заготовленные ответы."""

import base64
import json
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import patch

import test_agent_log as journal  # задаёт окружение с временной базой и фиктивной моделью

from app.core.config import settings
from app.services import ai_agent, chat_images

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
PNG_URL = "data:image/png;base64," + base64.b64encode(PNG).decode()


class AgentCase(unittest.TestCase):
    say = journal.AgentLogTest.say

    def setUp(self):
        journal.AgentLogTest.setUp(self)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.images = Path(folder.name)
        patcher = patch.object(settings, "chat_images_dir", folder.name)
        patcher.start()
        self.addCleanup(patcher.stop)

    # --- помощники ---
    def run_tool(self, tool, args, text="сделай 1"):
        """Один ход чата: модель вызывает инструмент, потом отвечает словами."""
        self.model.queue += [journal.response(tool=tool, args=args), journal.response("Готово.")]
        res = self.say(text)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def read_tool(self, tool, args=None):
        """То, что инструмент вернул модели."""
        self.run_tool(tool, args or {})
        message = self.model.requests[-1]["messages"][-1]
        self.assertEqual(message["role"], "tool")
        return json.loads(message["content"])

    def confirm(self, body):
        self.assertTrue(body["actions"][0]["pending"], body)
        res = self.client.post(f"/ai/history/{body['message_id']}/actions/0/confirm")
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["actions"][0]

    def change(self, tool, args):
        """Правка или удаление: предложить и подтвердить."""
        self.model.queue.append(journal.response(tool=tool, args=args))
        return self.confirm(self.say("поменяй 1").json())

    def get(self, url, **params):
        return self.client.get(url, params={"ledger_id": self.ledger, **params}).json()

    def category(self, name):
        return next(c for c in self.client.get("/categories").json() if c["name"] == name)

    def expense(self, amount=270, category="Продукты", **extra):
        body = {"ledger_id": self.ledger, "category_id": self.category(category)["id"], "amount": amount}
        return self.client.post("/transactions", json={**body, "type": "expense", **extra}).json()


class RecordToolsTest(AgentCase):
    def test_category_is_created_once(self):
        args = {"name": "Кофе", "type": "expense", "icon": "cafe"}
        created = self.run_tool("create_category", args)["actions"][0]
        self.assertEqual(self.category("Кофе")["id"], created["category_id"])
        again = self.run_tool("create_category", args)["actions"][0]
        self.assertIn("уже есть", again["detail"])

    def test_close_name_goes_to_the_existing_category_and_unknown_one_is_created(self):
        base = {"amount": 10, "type": "expense"}
        self.run_tool("add_transaction", {**base, "category_name": "Продукт"})
        self.assertEqual(self.get("/transactions")[0]["category_id"], self.category("Продукты")["id"])
        action = self.run_tool("add_transaction", {**base, "category_name": "Рыбалка"})["actions"][0]
        self.assertIn("создана новая категория", action["detail"])
        self.assertEqual(self.category("Рыбалка")["icon"], "receipt")

    def test_project_and_date(self):
        args = {"amount": 10, "type": "expense", "category_name": "Продукты", "date": "2026-03-05"}
        self.run_tool("add_transaction", {**args, "project_name": "Дом на сутки"})
        self.run_tool("add_transaction", {**args, "project_name": "дом на сутки", "date": "не дата"})
        projects = self.get("/projects")
        self.assertEqual([p["name"] for p in projects], ["Дом на сутки"])
        dates = {t["date"] for t in self.get("/transactions")}
        self.assertEqual(dates, {"2026-03-05", date.today().isoformat()})
        self.run_tool("add_transaction", {**args, "project_name": "Дом на сутк"})
        self.assertEqual(len(self.get("/projects")), 1)

    def test_amount_is_not_invented_for_a_message_without_digits(self):
        body = self.run_tool(
            "add_transaction", {"amount": 500, "type": "expense", "category_name": "Продукты"}, text="ой всё"
        )
        self.assertEqual(body["actions"], [])
        self.assertEqual(self.get("/transactions"), [])

    def test_edit_and_delete_transaction(self):
        tx = self.expense()["id"]
        self.expense(5)
        done = self.change(
            "edit_transaction",
            {"transaction_id": tx, "amount": 300, "date": "2026-03-01", "description": "сыр",
             "category_name": "Транспорт"},
        )
        self.assertEqual(done["type"], "edit_transaction")
        saved = self.client.get(f"/transactions/{tx}").json()
        self.assertEqual((saved["amount"], saved["date"], saved["description"]), (300, "2026-03-01", "сыр"))
        self.assertEqual(saved["category_id"], self.category("Транспорт")["id"])
        deleted = self.change("delete_transaction", {"transaction_id": tx})
        self.assertEqual(deleted["restore_data"]["description"], "сыр")
        self.assertEqual(len(self.get("/transactions")), 1)

    def test_nothing_to_edit(self):
        self.assertEqual(self.run_tool("edit_transaction", {"amount": 1})["actions"], [])
        self.assertEqual(self.run_tool("delete_transaction", {"transaction_id": 999})["actions"], [])


class NoteToolsTest(AgentCase):
    def note(self, text="позвонить маме", **extra):
        return self.client.post("/notes", json={"ledger_id": self.ledger, "text": text, **extra}).json()

    def test_add_note_and_task(self):
        self.run_tool("add_note", {"text": "идея"})
        self.run_tool("add_note", {"text": "врач", "is_task": True, "date": "2026-03-05", "time": "15:00"})
        self.run_tool("add_note", {"text": "мусор в дате", "date": "завтра", "time": "вечером"})
        notes = {n["text"]: n for n in self.get("/notes")}
        self.assertEqual((notes["идея"]["is_task"], notes["идея"]["date"]), (False, None))
        self.assertEqual((notes["врач"]["date"], notes["врач"]["time"]), ("2026-03-05", "15:00:00"))
        self.assertIsNone(notes["мусор в дате"]["date"])

    def test_ticking_a_task_needs_no_confirmation(self):
        self.note(is_task=True)
        action = self.run_tool("edit_note", {"text_hint": "маме", "status": "done"})["actions"][0]
        self.assertFalse(action["pending"])
        self.assertEqual(self.get("/notes")[0]["status"], "done")

    def test_rewrite_and_delete_need_confirmation(self):
        note = self.note(title="семья", is_task=True, date="2026-03-05", time="10:00", priority="low")["id"]
        self.change(
            "edit_note",
            {"note_id": note, "new_text": "написать папе", "new_title": "дом", "new_date": "", "new_time": "",
             "priority": "high"},
        )
        saved = self.get("/notes")[0]
        self.assertEqual((saved["text"], saved["title"], saved["priority"]), ("написать папе", "дом", "high"))
        self.assertEqual((saved["date"], saved["time"]), (None, None))
        done = self.change("delete_note", {"text_hint": "папе"})
        self.assertEqual(done["restore_data"]["text"], "написать папе")
        self.assertEqual(self.get("/notes"), [])

    def test_note_must_be_identified_exactly(self):
        self.note("молоко", date="2026-03-01")
        self.note("молоко", date="2026-03-02")
        for args in ({}, {"text_hint": "хлеб"}, {"text_hint": "молоко"}):
            self.assertEqual(self.run_tool("delete_note", args)["actions"], [], args)
        self.change("delete_note", {"text_hint": "молоко", "date_hint": "2026-03-02"})
        self.assertEqual([n["date"] for n in self.get("/notes")], ["2026-03-01"])


class PlanToolsTest(AgentCase):
    def plan(self, **extra):
        body = {"ledger_id": self.ledger, "category_id": self.category("Подписки")["id"], "amount": 599,
                "day_of_month": 5, "description": "Netflix"}
        return self.client.post("/recurring-plans", json={**body, **extra}).json()

    def test_recurring_budget_makes_a_plan(self):
        args = {"category_name": "Подписки", "type": "expense", "planned_amount": 500, "day_of_month": 40,
                "description": "интернет"}
        action = self.run_tool("set_budget", args)["actions"][0]
        self.assertFalse(action["pending"])
        plan = self.get("/recurring-plans")[0]
        self.assertEqual((plan["description"], plan["amount"], plan["day_of_month"]), ("интернет", 500, 31))
        self.change("set_budget", {**args, "planned_amount": 700, "day_of_month": 10})
        plans = self.get("/recurring-plans")
        self.assertEqual([(p["id"], p["amount"], p["day_of_month"]) for p in plans], [(plan["id"], 700, 10)])

    def test_edit_and_disable_a_plan(self):
        plan = self.plan()["id"]
        self.change(
            "edit_recurring_plan",
            {"amount_hint": 599, "new_description": "Кино", "new_amount": 699, "new_day_of_month": 99},
        )
        saved = self.get("/recurring-plans")[0]
        self.assertEqual((saved["description"], saved["amount"], saved["day_of_month"]), ("Кино", 699, 31))
        done = self.change("delete_recurring_plan", {"description_hint": "кино"})
        self.assertEqual(done["restore_data"], {"recurring_plan_id": plan})
        self.assertEqual(self.get("/recurring-plans"), [])

    def test_ambiguous_or_missing_plan_is_not_touched(self):
        self.plan()
        self.plan(description="Музыка")
        self.assertEqual(self.run_tool("delete_recurring_plan", {"amount_hint": 599})["actions"], [])
        self.assertEqual(self.run_tool("delete_recurring_plan", {"description_hint": "газ"})["actions"], [])
        self.assertEqual(len(self.get("/recurring-plans")), 2)

    def test_recurring_tasks(self):
        for args in (
            {"text": "мусор", "recur_type": "weekly", "recur_day": 9},
            {"text": "аренда", "recur_type": "monthly"},
            {"text": "витамины", "recur_type": "daily", "recur_day": 3},
        ):
            self.run_tool("add_recurring_task", args)
        rules = {r["text"]: r["recur_day"] for r in self.get("/recurring-tasks")}
        self.assertEqual(rules, {"мусор": 7, "аренда": 1, "витамины": None})
        done = self.change("delete_recurring_task", {"text_hint": "мусор"})
        self.assertIn("recurring_task_id", done["restore_data"])
        self.assertEqual(len(self.get("/recurring-tasks")), 2)
        self.assertEqual(self.run_tool("delete_recurring_task", {"text_hint": "а"})["actions"], [])
        self.assertEqual(self.run_tool("delete_recurring_task", {"text_hint": "нет такой"})["actions"], [])


class ReadToolsTest(AgentCase):
    def test_find_transactions(self):
        self.expense(100, date="2026-03-01", description="такси домой")
        self.expense(200, date="2026-03-02", category="Транспорт")
        found = self.read_tool("find_transactions", {"query": "такси"})
        self.assertEqual((found["total_found"], found["sum_expense"]), (1, 100))
        found = self.read_tool("find_transactions", {"category_name": "транспорт", "type": "expense"})
        self.assertEqual([i["amount"] for i in found["items"]], [200])
        elsewhere = self.read_tool("find_transactions", {"query": "такси", "date_from": "2026-04-01"})
        self.assertEqual((elsewhere["total_found"], len(elsewhere["other_dates"])), (0, 1))
        self.assertIn("error", self.read_tool("find_transactions", {"date_from": "вчера"}))

    def test_notes_plans_and_agenda(self):
        today = date.today()
        for text, extra in (
            ("сегодня", {"date": str(today), "is_task": True, "time": "10:00"}),
            ("просрочено", {"date": str(today - timedelta(days=3)), "is_task": True}),
            ("когда-нибудь", {"is_task": True}),
            ("просто мысль", {}),
        ):
            self.client.post("/notes", json={"ledger_id": self.ledger, "text": text, **extra})
        for body in (
            {"text": "каждый день", "recur_type": "daily"},
            {"text": "по неделям", "recur_type": "weekly", "recur_day": today.isoweekday()},
            {"text": "по месяцам", "recur_type": "monthly", "recur_day": today.day},
        ):
            self.client.post("/recurring-tasks", json={"ledger_id": self.ledger, **body})
        category = self.category("Подписки")["id"]
        self.client.post("/recurring-plans", json={"ledger_id": self.ledger, "category_id": category,
                                                    "amount": 99, "day_of_month": today.day})
        self.client.post("/budgets", json={"ledger_id": self.ledger, "category_id": category,
                                            "period": f"{today:%Y-%m}", "planned_amount": 1000})

        notes = self.read_tool("list_notes", {"only_tasks": True, "status": "todo"})
        self.assertEqual(notes["total_found"], 3)
        self.assertEqual(self.read_tool("list_notes", {"query": "мысль"})["total_found"], 1)
        plans = self.read_tool("list_plans")
        self.assertEqual(
            (len(plans["budgets"]), len(plans["recurring_payments"]), len(plans["recurring_tasks"])), (1, 1, 3)
        )
        agenda = self.read_tool("get_agenda")
        self.assertEqual([n["text"] for n in agenda["tasks_today"]], ["сегодня"])
        self.assertEqual([n["text"] for n in agenda["tasks_overdue"]], ["просрочено"])
        self.assertEqual([n["text"] for n in agenda["tasks_without_date"]], ["когда-нибудь"])
        self.assertEqual(len(agenda["recurring_tasks_today"]), 3)
        self.assertEqual(agenda["payments_next_7_days"][0]["amount"], 99)

    def test_statistics_tools(self):
        self.expense(100, date=str(date.today()))
        self.assertEqual(self.read_tool("get_stats")["total_expense"], 100)
        self.assertEqual(self.read_tool("find_budget_holes")["holes"][0]["severity"], "no_budget_set")
        compared = self.read_tool("compare_spending")
        self.assertEqual(compared["spent_to_date"], 100)
        self.assertNotIn("current_cumulative", compared)

    def test_cannot_process_changes_nothing(self):
        body = self.run_tool("cannot_process", {"reason": "непонятно"}, text="эх")
        self.assertEqual((body["actions"], body["reply"]), ([], "Готово."))


class ConversationTest(AgentCase):
    def test_bad_arguments_and_unknown_tool_are_reported_to_the_model(self):
        broken = journal.response(tool="add_note")
        broken.choices[0].message.tool_calls[0].function.arguments = "{не json"
        for first in (broken, journal.response(tool="fly_away")):
            self.model.queue += [first, journal.response("Не вышло.")]
            self.assertEqual(self.say("x 1").json()["actions"], [])
            self.assertIn("error", self.model.requests[-1]["messages"][-1]["content"])

    def test_endless_tool_calls_are_cut_off(self):
        self.model.queue += [journal.response(tool="get_agenda") for _ in range(5)]
        body = self.say("что сегодня").json()
        self.assertIsNone(body["message_id"])
        self.assertIn("довести", body["reply"])

    def test_history_is_sent_back_and_paged(self):
        self.run_tool("add_note", {"text": "раз"}, text="первое")
        self.run_tool("add_note", {"text": "два"}, text="второе")
        sent = [m["content"] for m in self.model.requests[-2]["messages"]]
        self.assertIn("первое", sent)
        history = self.get("/ai/history")
        self.assertEqual([m["role"] for m in history], ["user", "assistant", "user", "assistant"])
        older = self.get("/ai/history", before_id=history[2]["id"])
        self.assertEqual([m["id"] for m in older], [history[0]["id"], history[1]["id"]])

    def test_action_addresses_are_checked(self):
        body = self.run_tool("add_note", {"text": "раз"})
        for url in (f"/ai/history/999/actions/0/confirm", f"/ai/history/{body['message_id']}/actions/5/cancel"):
            self.assertEqual(self.client.post(url).status_code, 404, url)
        base = f"/ai/history/{body['message_id']}/actions/0"
        self.assertEqual(self.client.post(f"{base}/confirm").status_code, 409)
        undone = self.client.post(f"{base}/cancel").json()
        self.assertTrue(undone["actions"][0]["cancelled"])

    def test_foreign_ledger(self):
        res = self.client.post("/ai/chat", json={"ledger_id": 999, "message": "x"})
        self.assertEqual(res.json()["code"], "LEDGER_NOT_FOUND")
        for res in (
            self.client.delete("/ai/history", params={"ledger_id": 999}),
            self.client.get("/ai/chat-images/999/a.png"),
        ):
            self.assertEqual(res.json()["code"], "LEDGER_NOT_FOUND")

    def test_long_chat_is_folded_into_memory(self):
        url = f"/ledgers/{self.ledger}/memory"
        with patch.object(ai_agent, "SUMMARIZE_EVERY_N_MESSAGES", 2):
            self.model.queue += [
                journal.response(tool="add_note", args={"text": "раз"}),
                journal.response("Готово."),
                journal.response("- любит кофе"),
            ]
            self.say("запиши раз")
            self.assertEqual(self.client.get(url).json()["summary"], "- любит кофе")
            # Память уходит в подсказку следующего хода, а сбой пересказа чат не ломает.
            self.model.queue += [
                journal.response(tool="add_note", args={"text": "два"}),
                journal.response("Готово."),
                RuntimeError("provider down"),
            ]
            res = self.say("запиши два")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertIn("любит кофе", self.model.requests[-2]["messages"][0]["content"])
        self.assertEqual(self.client.get(url).json()["summary"], "- любит кофе")
        kinds = [(r["kind"], r["status"]) for r in self.client.get("/ai/runs").json()]
        self.assertEqual(kinds[:1], [("memory", "error")])
        self.client.delete("/ai/history", params={"ledger_id": self.ledger})
        self.assertEqual(self.get("/ai/history"), [])

    def test_client_is_built_once_from_settings(self):
        with patch.object(ai_agent, "_client", None):
            client = ai_agent.get_client()
            self.assertIs(ai_agent.get_client(), client)
            self.assertIn("127.0.0.1", str(client.base_url))


class ChatImageTest(AgentCase):
    def send_photo(self, images, message=""):
        self.model.queue += [
            journal.response(tool="add_transaction",
                             args={"amount": 50, "type": "expense", "category_name": "Продукты"}),
            journal.response("Записал."),
        ]
        body = {"ledger_id": self.ledger, "message": message, "images": images}
        res = self.client.post("/ai/chat", json=body)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def test_photo_is_stored_served_and_removed_with_history(self):
        self.send_photo([PNG_URL])
        stored = self.get("/ai/history")[0]
        self.assertTrue(stored["content"].endswith("[фото]"))
        url = stored["images"][0]
        self.assertEqual(self.client.get(url).content, PNG)
        self.assertEqual(self.client.get(f"/ai/chat-images/{self.ledger}/no.png").status_code, 404)
        sent = next(m["content"] for m in self.model.requests[0]["messages"] if m["role"] == "user")
        self.assertEqual([part["type"] for part in sent], ["text", "image_url"])

        self.client.delete("/ai/history", params={"ledger_id": self.ledger})

        self.assertEqual(self.client.get(url).status_code, 404)

    def test_several_photos(self):
        self.send_photo([PNG_URL, PNG_URL], message="чеки")
        stored = self.get("/ai/history")[0]
        self.assertEqual(stored["content"], "чеки [фото x2]")
        self.assertEqual(len(stored["images"]), 2)

    def test_only_real_images_are_written(self):
        def url(data):
            return "data:image/png;base64," + base64.b64encode(data).decode()

        samples = [url(b"\xff\xd8\xff0"), url(b"RIFF0000WEBP"), url(b"GIF89a0"), url(b"<svg/>"), "http://x/a.png"]
        saved = chat_images.save_chat_images(samples, 7)
        self.assertEqual([Path(p).suffix for p in saved], [".jpg", ".webp", ".gif"])
        self.assertEqual(chat_images.save_chat_images(["data:image/png;base64,%%%"], 7), [])
        self.assertEqual(chat_images.save_chat_images([], 7), [])
        with patch.object(chat_images, "_MAX_IMAGE_BYTES", 4):
            self.assertEqual(chat_images.save_chat_images([PNG_URL], 7), [])
        self.assertEqual(len(chat_images.save_chat_images([PNG_URL] * 9, 8)), 5)

    def test_paths_cannot_leave_the_ledger_folder(self):
        mine = chat_images.save_chat_images([PNG_URL], 1)[0]
        other = chat_images.save_chat_images([PNG_URL], 2)[0]
        outside = self.images.parent / "outside.png"
        self.assertIsNotNone(chat_images.resolve_chat_image(mine, 1))
        self.assertIsNone(chat_images.resolve_chat_image(other, 1))
        self.assertIsNone(chat_images.resolve_chat_image(f"1/../{other}", 1))
        self.assertIsNone(chat_images.resolve_chat_image("../outside.png", 1))
        outside.write_bytes(PNG)
        self.addCleanup(outside.unlink, missing_ok=True)
        chat_images.delete_chat_images(json.dumps(["../outside.png", mine]))
        self.assertTrue(outside.exists())
        self.assertIsNone(chat_images.resolve_chat_image(mine, 1))
        chat_images.delete_ledger_images(2)
        self.assertIsNone(chat_images.resolve_chat_image(other, 2))


if __name__ == "__main__":
    unittest.main()
