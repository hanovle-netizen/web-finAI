"""Заметки, задачи и повторяющиеся задачи."""

import unittest

from support import ApiCase

from app.core.errors import ErrorCode


class NoteTest(ApiCase):
    def note(self, text="купить хлеб", **extra):
        return self.post("/notes", {"ledger_id": self.ledger, "text": text, **extra})

    def test_lifecycle(self):
        note = self.note(is_task=True, date="2026-03-05", time="09:30", priority="high")
        self.assertEqual((note["status"], note["time"]), ("todo", "09:30:00"))
        done = self.put(f"/notes/{note['id']}", {"status": "done", "time": None, "priority": None})
        self.assertEqual((done["status"], done["time"], done["priority"]), ("done", None, None))
        self.delete(f"/notes/{note['id']}")
        self.assertEqual(self.get("/notes", ledger_id=self.ledger), [])

    def test_date_filter(self):
        for day in ("2026-03-01", "2026-03-15", "2026-04-01"):
            self.note(day, date=day)
        found = self.get("/notes", ledger_id=self.ledger, date_from="2026-03-02", date_to="2026-03-31")
        self.assertEqual([n["text"] for n in found], ["2026-03-15"])

    def test_required_field_cannot_be_cleared(self):
        note = self.note()["id"]
        res = self.client.put(f"/notes/{note}", json={"text": None})
        self.assertError(res, ErrorCode.VALIDATION_ERROR)

    def test_missing_note(self):
        self.assertError(self.client.put("/notes/999", json={"text": "x"}), ErrorCode.NOTE_NOT_FOUND)
        self.assertError(self.client.delete("/notes/999"), ErrorCode.NOTE_NOT_FOUND)


class RecurringTaskTest(ApiCase):
    def rule(self, **extra):
        body = {"ledger_id": self.ledger, "text": "витамины", "recur_type": "daily", **extra}
        return self.post("/recurring-tasks", body)

    def test_lifecycle(self):
        rule = self.rule(priority="low")["id"]
        changed = self.put(f"/recurring-tasks/{rule}", {"recur_type": "weekly", "recur_day": 3})
        self.assertEqual((changed["recur_type"], changed["recur_day"]), ("weekly", 3))
        self.delete(f"/recurring-tasks/{rule}")
        self.assertEqual(self.get("/recurring-tasks", ledger_id=self.ledger), [])
        self.put(f"/recurring-tasks/{rule}", {"is_active": True})
        self.assertEqual(len(self.get("/recurring-tasks", ledger_id=self.ledger)), 1)

    def test_one_note_per_rule_and_day(self):
        rule = self.rule(title="Здоровье")["id"]
        url = f"/recurring-tasks/{rule}/materialize"
        first = self.post(url, {"date": "2026-03-05"})
        self.assertEqual((first["status"], first["is_task"], first["recurring_task_id"]), ("todo", True, rule))
        again = self.post(url, {"date": "2026-03-05", "status": "done"})
        self.assertEqual((again["id"], again["status"]), (first["id"], "done"))
        untouched = self.post(url, {"date": "2026-03-05", "status": None})
        self.assertEqual(untouched["status"], "done")
        self.assertNotEqual(self.post(url, {"date": "2026-03-06"})["id"], first["id"])
        self.assertEqual(len(self.get("/notes", ledger_id=self.ledger)), 2)

    def test_missing_rule(self):
        for res in (
            self.client.put("/recurring-tasks/999", json={"text": "x"}),
            self.client.delete("/recurring-tasks/999"),
            self.client.post("/recurring-tasks/999/materialize", json={"date": "2026-03-05"}),
        ):
            self.assertError(res, ErrorCode.RECURRING_TASK_NOT_FOUND)


if __name__ == "__main__":
    unittest.main()
