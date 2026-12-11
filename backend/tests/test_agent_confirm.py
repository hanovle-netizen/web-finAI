"""Changes and deletions happen only after the user's yes."""
import unittest

from test_agent_log import AgentLogTest, response  # sets up the throwaway database first

from app.core.db import engine
from app.models.models import Transaction
from sqlmodel import Session


class ConfirmTest(AgentLogTest):
    def propose(self, tool="delete_transaction", args=None):
        self.add_expense()
        self.model.queue.append(response(tool=tool, args=args or {}))
        return self.say("удали последнюю трату").json()

    def transactions(self):
        return self.client.get(f"/transactions?ledger_id={self.ledger}").json()

    def act(self, message_id, what="confirm", index=0):
        return self.client.post(f"/ai/history/{message_id}/actions/{index}/{what}")

    def test_nothing_is_deleted_before_yes(self):
        asked_before = 2
        body = self.propose()
        self.assertTrue(body["actions"][0]["pending"])
        self.assertIn("Нужно ваше подтверждение", body["reply"])
        self.assertEqual(len(self.transactions()), 1)
        self.assertEqual(len(self.model.requests), asked_before + 1)  # no second paid call

    def test_yes_deletes_once_and_can_be_undone(self):
        body = self.propose()
        done = self.act(body["message_id"]).json()
        self.assertEqual(self.transactions(), [])
        self.assertFalse(done["actions"][0]["pending"])
        self.assertEqual(done["actions"][0]["restore_data"]["amount"], 270)
        self.assertTrue(done["content"].startswith("Сделано"))
        self.assertEqual(self.act(body["message_id"]).status_code, 409)

    def test_no_keeps_the_record_and_blocks_a_later_yes(self):
        body = self.propose()
        self.assertTrue(self.act(body["message_id"], "cancel").json()["actions"][0]["cancelled"])
        self.assertEqual(self.act(body["message_id"]).status_code, 409)
        self.assertEqual(len(self.transactions()), 1)

    def test_changed_record_is_left_alone(self):
        body = self.propose()
        tx = self.transactions()[0]
        self.client.put(f"/transactions/{tx['id']}", json={"amount": 999})
        refused = self.act(body["message_id"])
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(self.transactions()[0]["amount"], 999)

    def test_yes_hits_the_record_that_was_proposed_not_the_newest(self):
        body = self.propose()
        self.add_expense()
        self.act(body["message_id"])
        self.assertEqual(len(self.transactions()), 1)

    def test_foreign_ledger_id_is_refused(self):
        self.add_expense()
        other = self.client.post("/ledgers", json={"name": "ИП", "kind": "business"}).json()["id"]
        category = self.client.get("/categories").json()[0]
        with Session(engine) as session:
            alien = Transaction(user_id=1, ledger_id=other, amount=5, type=category["type"], category_id=category["id"])
            session.add(alien)
            session.commit()
            alien_id = alien.id
        self.model.queue += [response(tool="delete_transaction", args={"transaction_id": alien_id}), response("Не нашёл.")]
        self.assertEqual(self.say("удали").json()["actions"], [])

    def test_edit_waits_too(self):
        body = self.propose("edit_transaction", {"amount": 300})
        self.assertEqual(self.transactions()[0]["amount"], 270)
        self.act(body["message_id"])
        self.assertEqual(self.transactions()[0]["amount"], 300)

    def test_overwriting_a_budget_waits_but_a_new_one_does_not(self):
        budget = {"category_name": "Продукты", "type": "expense", "planned_amount": 1000}
        self.model.queue += [response(tool="set_budget", args=budget), response("Готово.")]
        self.assertFalse(self.say("бюджет 1000").json()["actions"][0]["pending"])
        self.model.queue.append(response(tool="set_budget", args={**budget, "planned_amount": 2000}))
        self.assertTrue(self.say("бюджет 2000").json()["actions"][0]["pending"])


# Only the confirmation tests here; the journal tests run from their own module.
for name in [n for n in dir(AgentLogTest) if n.startswith("test_")]:
    setattr(ConfirmTest, name, None)
del AgentLogTest

if __name__ == "__main__":
    unittest.main()
