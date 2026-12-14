"""Обновление старой базы SQLite: данные переживают добавление разделов и статусов задач."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from sqlalchemy import text
from sqlmodel import create_engine

import support  # noqa: F401  окружение с временной базой

from app.core import db

OLD_SCHEMA = [
    "CREATE TABLE user (id INTEGER PRIMARY KEY, username VARCHAR, hashed_password VARCHAR, created_at DATETIME)",
    "CREATE TABLE chatmessage (id INTEGER PRIMARY KEY, user_id INTEGER, role VARCHAR, content VARCHAR, created_at DATETIME)",
    'CREATE TABLE "transaction" (id INTEGER PRIMARY KEY, user_id INTEGER, amount FLOAT)',
    "CREATE TABLE budget (id INTEGER PRIMARY KEY, user_id INTEGER)",
    "CREATE TABLE recurringplan (id INTEGER PRIMARY KEY, user_id INTEGER)",
    "CREATE TABLE note (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, date DATE NOT NULL, "
    "title VARCHAR, text VARCHAR NOT NULL, created_at DATETIME NOT NULL)",
    "CREATE TABLE category (id INTEGER PRIMARY KEY, user_id INTEGER, name VARCHAR, icon VARCHAR)",
    "INSERT INTO user VALUES (1, 'u', 'h', CURRENT_TIMESTAMP)",
    'INSERT INTO "transaction" VALUES (1, 1, 270)',
    "INSERT INTO note VALUES (1, 1, '2026-01-01', 't', 'старая заметка', CURRENT_TIMESTAMP)",
    "INSERT INTO category VALUES (1, 1, 'Продукты', '🛒')",
    "INSERT INTO category VALUES (2, 1, 'Интернет', '💻')",
    "INSERT INTO category VALUES (3, 1, 'Фриланс', '💻')",
]


class MigrationTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.engine = create_engine(f"sqlite:///{Path(folder.name) / 'old.db'}")
        self.addCleanup(self.engine.dispose)
        with self.engine.begin() as conn:
            for statement in OLD_SCHEMA:
                conn.execute(text(statement))

    def rows(self, query):
        with self.engine.connect() as conn:
            return [tuple(r) for r in conn.execute(text(query))]

    def test_old_database_is_upgraded_and_keeps_data(self):
        with patch.object(db, "engine", self.engine):
            db.init_db()
            db.init_db()  # повторный запуск ничего не портит

        self.assertEqual(self.rows("SELECT user_id, kind, is_default FROM ledger"), [(1, "personal", 1)])
        ledger = self.rows("SELECT id FROM ledger")[0][0]
        self.assertEqual(self.rows('SELECT amount, ledger_id, project_id FROM "transaction"'), [(270, ledger, None)])
        self.assertEqual(
            self.rows("SELECT text, ledger_id, date, is_task, status, time FROM note"),
            [("старая заметка", ledger, "2026-01-01", 0, "todo", None)],
        )
        self.assertEqual(
            self.rows("SELECT icon FROM category ORDER BY id"), [("shopping_cart",), ("internet",), ("freelance",)]
        )
        columns = {r[1] for r in self.rows("PRAGMA table_info(chatmessage)")}
        self.assertTrue({"actions_json", "image_paths", "ledger_id"} <= columns)

    def test_other_databases_are_left_alone(self):
        with patch.object(db.settings, "database_url", "postgresql://nowhere/db"):
            with patch.object(db, "engine", None):
                db._run_sqlite_migrations()


if __name__ == "__main__":
    unittest.main()
