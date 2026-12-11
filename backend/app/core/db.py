from sqlalchemy import text
from sqlmodel import SQLModel, Session, create_engine

from app.core.config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args)


def _table_columns(conn, table: str) -> set[str]:
    # PRAGMA doesn't accept bound parameters, and "transaction" is a reserved word that
    # needs quoting even here — double quotes are the standard SQL identifier quoting.
    return {row[1] for row in conn.execute(text(f'PRAGMA table_info("{table}")'))}


def _run_sqlite_migrations() -> None:
    # create_all() only adds missing tables, never columns on existing ones — for a
    # single-user SQLite app, patching in new nullable columns by hand is simpler
    # than pulling in a full migration framework.
    if not settings.database_url.startswith("sqlite"):
        return
    with engine.connect() as conn:
        chat_cols = _table_columns(conn, "chatmessage")
        if chat_cols and "actions_json" not in chat_cols:
            conn.execute(text("ALTER TABLE chatmessage ADD COLUMN actions_json TEXT"))
            conn.commit()
        chat_cols = _table_columns(conn, "chatmessage")
        if chat_cols and "image_paths" not in chat_cols:
            conn.execute(text("ALTER TABLE chatmessage ADD COLUMN image_paths TEXT"))
            conn.commit()

        # Ledgers ("Личное" / "ИП"): every existing user needs a default ledger, and every
        # pre-existing row in transaction/budget/recurringplan/note needs to be assigned to
        # it, since those tables didn't have the concept of a ledger before.
        user_ids = [row[0] for row in conn.execute(text("SELECT id FROM user"))]
        for user_id in user_ids:
            has_ledger = conn.execute(
                text("SELECT 1 FROM ledger WHERE user_id = :uid LIMIT 1"), {"uid": user_id}
            ).first()
            if not has_ledger:
                conn.execute(
                    text(
                        "INSERT INTO ledger (user_id, name, kind, is_default, created_at) "
                        "VALUES (:uid, 'Личное', 'personal', 1, CURRENT_TIMESTAMP)"
                    ),
                    {"uid": user_id},
                )
        conn.commit()

        default_ledger_by_user = {
            row[0]: row[1]
            for row in conn.execute(text("SELECT user_id, id FROM ledger WHERE is_default = 1"))
        }

        for table in ("transaction", "budget", "recurringplan", "note", "chatmessage"):
            quoted = f'"{table}"'
            cols = _table_columns(conn, table)
            if "ledger_id" not in cols:
                conn.execute(text(f"ALTER TABLE {quoted} ADD COLUMN ledger_id INTEGER"))
                conn.commit()
            if "project_id" not in cols and table == "transaction":
                conn.execute(text(f"ALTER TABLE {quoted} ADD COLUMN project_id INTEGER"))
                conn.commit()
            for user_id, ledger_id in default_ledger_by_user.items():
                conn.execute(
                    text(f"UPDATE {quoted} SET ledger_id = :lid WHERE user_id = :uid AND ledger_id IS NULL"),
                    {"lid": ledger_id, "uid": user_id},
                )
        conn.commit()

        # Note gained task support (is_task/completed) and its date became optional (a note
        # no longer has to be pinned to a day, like a plain phone note) — SQLite can't drop
        # a NOT NULL constraint via ALTER TABLE, so this rebuilds the table (the standard
        # rename/create/copy/drop pattern) only when the old schema is still in place.
        # Nothing else has a FK on note.id, so this rebuild is safe; still, back up
        # finance.db before running this against real data on a deploy.
        note_cols = _table_columns(conn, "note")
        if note_cols and "is_task" not in note_cols:
            conn.execute(text("ALTER TABLE note RENAME TO note_old"))
            conn.execute(
                text(
                    "CREATE TABLE note ("
                    "id INTEGER NOT NULL, user_id INTEGER NOT NULL, ledger_id INTEGER, "
                    "date DATE, title VARCHAR, text VARCHAR NOT NULL, "
                    "is_task BOOLEAN NOT NULL DEFAULT 0, completed BOOLEAN NOT NULL DEFAULT 0, "
                    "created_at DATETIME NOT NULL, PRIMARY KEY (id), "
                    "FOREIGN KEY(user_id) REFERENCES user (id))"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO note (id, user_id, ledger_id, date, title, text, is_task, completed, created_at) "
                    "SELECT id, user_id, ledger_id, date, title, text, 0, 0, created_at FROM note_old"
                )
            )
            conn.execute(text("DROP TABLE note_old"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_note_date ON note (date)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_note_user_id ON note (user_id)"))
            conn.commit()

        # Tasks gained a 3-state pipeline (todo/in_progress/done, for the kanban board)
        # instead of a plain completed flag, plus priority and a link back to the
        # RecurringTask rule that materialized them — another rebuild, same reasoning
        # as the one above (this one drops the now-redundant completed column too).
        note_cols = _table_columns(conn, "note")
        if note_cols and "status" not in note_cols:
            conn.execute(text("ALTER TABLE note RENAME TO note_old"))
            conn.execute(
                text(
                    "CREATE TABLE note ("
                    "id INTEGER NOT NULL, user_id INTEGER NOT NULL, ledger_id INTEGER, "
                    "date DATE, title VARCHAR, text VARCHAR NOT NULL, "
                    "is_task BOOLEAN NOT NULL DEFAULT 0, status VARCHAR NOT NULL DEFAULT 'todo', "
                    "priority VARCHAR, recurring_task_id INTEGER, created_at DATETIME NOT NULL, "
                    "PRIMARY KEY (id), FOREIGN KEY(user_id) REFERENCES user (id), "
                    "FOREIGN KEY(recurring_task_id) REFERENCES recurringtask (id))"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO note (id, user_id, ledger_id, date, title, text, is_task, status, "
                    "priority, recurring_task_id, created_at) "
                    "SELECT id, user_id, ledger_id, date, title, text, is_task, "
                    "CASE WHEN completed THEN 'done' ELSE 'todo' END, NULL, NULL, created_at FROM note_old"
                )
            )
            conn.execute(text("DROP TABLE note_old"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_note_date ON note (date)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_note_user_id ON note (user_id)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_note_recurring_task_id ON note (recurring_task_id)"))
            conn.commit()

        # Notes/tasks gained an optional time-of-day (alongside the existing date) — plain
        # nullable column, no rebuild needed this time.
        note_cols = _table_columns(conn, "note")
        if note_cols and "time" not in note_cols:
            conn.execute(text("ALTER TABLE note ADD COLUMN time TIME"))
            conn.commit()

        # Category icons used to be raw emoji (rendered as Text(emoji) in the app); the UI
        # switched to line icons picked by a string key, so pre-existing rows still holding
        # an emoji need to be translated to the matching key or they'd render as garbage.
        category_cols = _table_columns(conn, "category")
        if category_cols:
            emoji_to_key = {
                "🛒": "shopping_cart", "☕": "cafe", "🚗": "car", "🏠": "home", "💊": "health",
                "👕": "clothing", "🎮": "gaming", "📱": "subscriptions", "📚": "books",
                "🚬": "bad_habits", "🧾": "receipt", "🍔": "fastfood", "✈️": "travel",
                "🎁": "gift", "💼": "work", "💻": "freelance", "💰": "money", "🏦": "bank",
                "🐾": "pets", "🔧": "repair", "💅": "beauty", "🎓": "education",
                "⚽": "sports", "🎬": "entertainment", "❓": "other",
            }
            for emoji, key in emoji_to_key.items():
                conn.execute(
                    text("UPDATE category SET icon = :key WHERE icon = :emoji"),
                    {"key": key, "emoji": emoji},
                )
            # "Интернет" and "Фриланс" both used to share the 💻 emoji, so the generic
            # emoji->key pass above collapsed them onto the same "freelance" icon —
            # give "Интернет" its own distinct icon.
            conn.execute(
                text("UPDATE category SET icon = 'internet' WHERE name = 'Интернет' AND icon = 'freelance'")
            )
        conn.commit()


def init_db() -> None:
    from app.models import models  # noqa: F401  ensure models are registered

    SQLModel.metadata.create_all(engine)
    _run_sqlite_migrations()


def get_session():
    with Session(engine) as session:
        yield session
