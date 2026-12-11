from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    ai,
    auth,
    bank,
    budgets,
    categories,
    ledgers,
    notes,
    projects,
    recurring,
    recurring_tasks,
    stats,
    transactions,
)
from app.core.config import check_settings, settings
from app.core.db import init_db
from app.core.errors import register_error_handlers

app = FastAPI(title="Финансовый трекер API")
register_error_handlers(app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    # Токен идёт в заголовке Authorization, cookies не используются.
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    check_settings(settings)
    init_db()


app.include_router(auth.router)
app.include_router(ledgers.router)
app.include_router(projects.router)
app.include_router(categories.router)
app.include_router(transactions.router)
app.include_router(budgets.router)
app.include_router(recurring.router)
app.include_router(recurring_tasks.router)
app.include_router(notes.router)
app.include_router(stats.router)
app.include_router(ai.router)
app.include_router(bank.router)


@app.get("/health")
def health():
    return {"status": "ok"}
