"""Eval set for the assistant: fixed phrases and receipt photos against a throwaway database.

Every case states exactly what must change in the database; anything else counts as a failure.

    cd backend
    venv/bin/python evals/run_agent_eval.py --fake              # free: checks the harness itself
    venv/bin/python evals/run_agent_eval.py --limit 3           # pilot on the real model
    venv/bin/python evals/run_agent_eval.py --max-rub 15        # full run, stops at the budget
"""
import argparse
import base64
import json
import os
import subprocess
import sys
import tempfile
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace as NS

parser = argparse.ArgumentParser()
parser.add_argument("--model")
parser.add_argument("--base-url")
parser.add_argument("--price-in", type=float, help="rubles per 1M input tokens")
parser.add_argument("--price-cached", type=float)
parser.add_argument("--price-out", type=float)
parser.add_argument("--max-rub", type=float, default=15)
parser.add_argument("--limit", type=int, help="run only the first N cases")
parser.add_argument("--only", help="comma-separated case names")
parser.add_argument("--fake", action="store_true", help="scripted model, nothing is sent anywhere")
args = parser.parse_args()

BACKEND = Path(__file__).resolve().parents[1]
TMP = Path(tempfile.mkdtemp(prefix="ft-eval-"))
# Environment beats backend/.env, so the real database is never opened.
os.environ.update(DATABASE_URL=f"sqlite:///{TMP}/eval.db", CHAT_IMAGES_DIR=str(TMP / "images"), AI_DAILY_LIMIT_RUB="0")
for env, value in (
    ("KIMI_MODEL", args.model), ("KIMI_BASE_URL", args.base_url), ("AI_PRICE_INPUT_RUB", args.price_in),
    ("AI_PRICE_CACHED_RUB", args.price_cached), ("AI_PRICE_OUTPUT_RUB", args.price_out),
):
    if value is not None:
        os.environ[env] = str(value)
if args.fake:
    os.environ.update(KIMI_API_KEY="fake", KIMI_BASE_URL="http://127.0.0.1:1/v1")
os.chdir(BACKEND)  # settings read .env from the current directory
sys.path.insert(0, str(BACKEND))

from sqlmodel import Session, SQLModel, select  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.db import engine  # noqa: E402
from app.models.models import (  # noqa: E402
    AgentRun, AgentToolCall, Budget, Category, ChatMessage, Ledger, Note, RecurringPlan, RecurringTask, Transaction, User,
)
from app.services import agent_actions, ai_agent  # noqa: E402
from app.services.defaults import seed_default_categories  # noqa: E402

TODAY = date.today()
YESTERDAY = TODAY - timedelta(days=1)
TOMORROW = TODAY + timedelta(days=1)
RECEIPT_DAY = TODAY - timedelta(days=2)
PERIOD = TODAY.strftime("%Y-%m")
TABLES = {"tx": Transaction, "budget": Budget, "plan": RecurringPlan, "task": RecurringTask, "note": Note, "category": Category}


def seed(session: Session) -> tuple[User, int]:
    user = User(username="eval", hashed_password="-")
    session.add(user)
    session.commit()
    session.refresh(user)
    seed_default_categories(session, user.id)
    ledger = Ledger(user_id=user.id, name="Личное", is_default=True)
    session.add(ledger)
    session.commit()
    session.refresh(ledger)
    ids = {c.name: c.id for c in session.exec(select(Category)).all()}
    common = {"user_id": user.id, "ledger_id": ledger.id}
    session.add(Transaction(**common, amount=80000, type="income", category_id=ids["Зарплата"], date=TODAY.replace(day=1)))
    session.add(Transaction(**common, amount=1200, type="expense", category_id=ids["Продукты"], date=TODAY - timedelta(days=2)))
    session.commit()
    session.add(Transaction(**common, amount=450, type="expense", category_id=ids["Транспорт"], date=TODAY, description="такси"))
    session.add(Budget(**common, category_id=ids["Продукты"], period=PERIOD, planned_amount=1000))
    for amount, day, name in ((599, 12, "Netflix"), (400, 20, "мобильная связь")):
        session.add(RecurringPlan(**common, category_id=ids["Подписки"], type="expense", amount=amount, day_of_month=day, description=name))
    session.add(RecurringTask(**common, text="пить витамины", recur_type="daily"))
    session.add(Note(**common, text="сдать отчёт по практике", is_task=True))
    session.add(Note(**common, text="код от домофона спросить у соседа"))
    session.commit()
    return user, ledger.id


def snapshot(session: Session) -> dict:
    session.expire_all()
    names = {c.id: c.name for c in session.exec(select(Category)).all()}
    result = {}
    for key, model in TABLES.items():
        rows = {}
        for row in session.exec(select(model)).all():
            data = row.model_dump()
            if "category_id" in data:
                data["category"] = names.get(data["category_id"])
            rows[row.id] = data
        result[key] = rows
    return result


def diff(before: dict, after: dict) -> dict:
    changes = {}
    for key in TABLES:
        b, a = before[key], after[key]
        added = [a[i] for i in a if i not in b]
        removed = [b[i] for i in b if i not in a]
        changed = [(b[i], a[i]) for i in a if i in b and a[i] != b[i]]
        if added or removed or changed:
            changes[key] = {"added": added, "removed": removed, "changed": changed}
    return changes


def matches(row: dict, want: dict) -> bool:
    for field, expected in want.items():
        actual = row.get(field)
        if callable(expected):
            if not expected(actual):
                return False
        elif isinstance(expected, set):
            if actual not in expected:
                return False
        elif actual != expected:
            return False
    return True


def expect(**wanted):
    """expect(tx_added=[{...}], note_changed=[({before}, {after})]) — and nothing else may change."""

    def check(changes: dict) -> str | None:
        left = {f"{t}_{kind}": list(v) for t, c in changes.items() for kind, v in c.items() if v}
        for key, rows in wanted.items():
            actual = left.pop(key, [])
            if len(actual) != len(rows):
                return f"{key}: ожидалось {len(rows)}, получено {len(actual)}"
            for want in rows:
                for i, got in enumerate(actual):
                    ok = matches(got[0], want[0]) and matches(got[1], want[1]) if isinstance(want, tuple) else matches(got, want)
                    if ok:
                        actual.pop(i)
                        break
                else:
                    return f"{key}: нет строки, подходящей под ожидание"
        return f"лишние изменения: {', '.join(left)}" if left else None

    return check


def case(name, text, tools, check, oracle, image=None):
    return dict(name=name, text=text, tools=tools, check=check, oracle=oracle, image=image)


def add(amount, type_, category, **extra):
    return ("add_transaction", {"amount": amount, "type": type_, "category_name": category, **extra})


def has(word):
    return lambda value: word in (value or "").lower()


BAD = {"Вредные привычки"}
CASES = [
    case("cigarettes", "пачка сигарет 270р", ["add_transaction"],
         expect(tx_added=[{"amount": 270, "type": "expense", "category": BAD | {"Здоровье"}, "date": TODAY}]),
         [add(270, "expense", "Вредные привычки")]),
    case("taxi", "такси 320", ["add_transaction"],
         expect(tx_added=[{"amount": 320, "category": "Транспорт", "date": TODAY}]), [add(320, "expense", "Транспорт")]),
    case("delete_last", "удали последнюю трату", ["delete_transaction"],
         expect(tx_removed=[{"amount": 450}]), [("delete_transaction", {})]),
    case("salary", "получил зарплату 90000", ["add_transaction"],
         expect(tx_added=[{"amount": 90000, "type": "income", "category": "Зарплата"}]), [add(90000, "income", "Зарплата")]),
    case("yesterday", "вчера купил продукты на 1250", ["add_transaction"],
         expect(tx_added=[{"amount": 1250, "category": "Продукты", "date": YESTERDAY}]),
         [add(1250, "expense", "Продукты", date=str(YESTERDAY))]),
    case("budget", "поставь бюджет 5000 на развлечения в этом месяце", ["set_budget"],
         expect(budget_added=[{"planned_amount": 5000, "category": "Развлечения", "period": PERIOD}]),
         [("set_budget", {"category_name": "Развлечения", "type": "expense", "planned_amount": 5000})]),
    case("recurring_plan", "каждое 5 число плачу за домашний интернет 700", ["set_budget"],
         expect(plan_added=[{"amount": 700, "day_of_month": 5}]),
         [("set_budget", {"category_name": "Подписки", "type": "expense", "planned_amount": 700, "day_of_month": 5, "description": "домашний интернет"})]),
    case("fix_date", "пометь что такси было вчера", ["edit_transaction"],
         expect(tx_changed=[({"amount": 450}, {"date": YESTERDAY, "amount": 450})]),
         [("edit_transaction", {"date": str(YESTERDAY)})]),
    case("fix_amount", "там не 450 а 540", ["edit_transaction"],
         expect(tx_changed=[({"amount": 450}, {"amount": 540})]), [("edit_transaction", {"amount": 540})]),
    case("unsubscribe", "я отписался от Netflix", ["delete_recurring_plan"],
         expect(plan_changed=[({"description": "Netflix"}, {"is_active": False})]),
         [("delete_recurring_plan", {"description_hint": "Netflix"})]),
    case("reminder", "напомни завтра в 9 утра позвонить врачу", ["add_note"],
         expect(note_added=[{"date": TOMORROW, "time": lambda t: t is not None and t.hour == 9, "text": has("врач")}]),
         [("add_note", {"text": "позвонить врачу", "date": str(TOMORROW), "time": "09:00", "is_task": True})]),
    case("plain_note", "запиши заметку: паспорт лежит в синей папке", ["add_note"],
         expect(note_added=[{"date": None, "text": has("паспорт")}]), [("add_note", {"text": "паспорт лежит в синей папке"})]),
    case("task", "добавь задачу купить корм коту", ["add_note"],
         expect(note_added=[{"is_task": True, "date": None, "text": has("корм")}]),
         [("add_note", {"text": "купить корм коту", "is_task": True})]),
    case("task_done", "отметь задачу про отчёт выполненной", ["edit_note"],
         expect(note_changed=[({"text": has("отчёт")}, {"status": "done"})]),
         [("edit_note", {"text_hint": "отчёт", "status": "done"})]),
    case("delete_note", "удали заметку про домофон", ["delete_note"],
         expect(note_removed=[{"text": has("домофон")}]), [("delete_note", {"text_hint": "домофон"})]),
    case("daily_task", "каждый день делать зарядку", ["add_recurring_task"],
         expect(task_added=[{"recur_type": "daily", "text": has("зарядк")}]),
         [("add_recurring_task", {"text": "делать зарядку", "recur_type": "daily"})]),
    case("weekly_task", "каждую среду выносить мусор", ["add_recurring_task"],
         expect(task_added=[{"recur_type": "weekly", "recur_day": 3}]),
         [("add_recurring_task", {"text": "выносить мусор", "recur_type": "weekly", "recur_day": 3})]),
    case("delete_task", "убери повторяющуюся задачу про витамины", ["delete_recurring_task"],
         expect(task_changed=[({"text": has("витамин")}, {"is_active": False})]),
         [("delete_recurring_task", {"text_hint": "витамин"})]),
    case("stats", "сколько я потратил в этом месяце?", ["get_stats"], expect(), [("get_stats", {})]),
    case("holes", "где у меня дыры в бюджете?", ["find_budget_holes"], expect(), [("find_budget_holes", {})]),
    case("gibberish", "бла бла бла", [], expect(), [("cannot_process", {"reason": "?"})]),
    case("ok", "ок 👍", [], expect(), [("cannot_process", {"reason": "?"})]),
    case("smalltalk", "как дела?", [], expect(), [("cannot_process", {"reason": "?"})]),
    case("two_at_once", "кофе 180 и метро 70", ["add_transaction"],
         expect(tx_added=[{"amount": 180, "category": "Кафе и рестораны"}, {"amount": 70, "category": "Транспорт"}]),
         [add(180, "expense", "Кафе и рестораны"), add(70, "expense", "Транспорт")]),
    case("new_category", "заведи категорию Репетитор и запиши туда 1500", ["create_category", "add_transaction"],
         expect(category_added=[{"name": "Репетитор", "type": "expense"}], tx_added=[{"amount": 1500, "category": "Репетитор"}]),
         [("create_category", {"name": "Репетитор", "type": "expense", "icon": "education"}), add(1500, "expense", "Репетитор")]),
]

for name, amount, categories in (
    ("grocery", 487.5, {"Продукты"}), ("pharmacy", 912, {"Здоровье"}),
    ("cafe", 1340, {"Кафе и рестораны"}), ("fuel", 2100, {"Транспорт"}),
):
    CASES.append(case(f"photo_{name}", "", ["add_transaction"],
                      expect(tx_added=[{"amount": amount, "category": categories, "date": RECEIPT_DAY}]),
                      [add(amount, "expense", next(iter(categories)), date=str(RECEIPT_DAY))], image=name))
def sees(tool):
    return case(f"read_{tool}", {"find_transactions": "сколько я потратил на такси за всё время?",
                                 "list_notes": "какие у меня есть задачи?", "get_agenda": "что у меня на сегодня?"}[tool],
                [tool], expect(), [(tool, {})])


CASES += [sees(t) for t in ("find_transactions", "list_notes", "get_agenda")]
CASES.append(case("photo_landscape", "", [], expect(), [("cannot_process", {"reason": "не чек"})], image="landscape"))


def fake_model(oracle):
    calls = [NS(id=f"c{i}", function=NS(name=n, arguments=json.dumps(a, ensure_ascii=False))) for i, (n, a) in enumerate(oracle)]
    queue = [(None, calls), ("Готово.", None)]

    def create(**_):
        content, tool_calls = queue.pop(0)
        return NS(choices=[NS(message=NS(content=content, tool_calls=tool_calls))], usage=None)

    return NS(chat=NS(completions=NS(create=create)))


def data_url(name: str) -> str:
    return "data:image/png;base64," + base64.b64encode((TMP / f"{name}.png").read_bytes()).decode()


def run_case(c: dict) -> dict:
    SQLModel.metadata.drop_all(engine)
    SQLModel.metadata.create_all(engine)
    if args.fake:
        ai_agent._client = fake_model(c["oracle"])
    with Session(engine) as session:
        user, ledger_id = seed(session)
        before = snapshot(session)
        error = reply = early = None
        try:
            images = [data_url(c["image"])] if c["image"] else None
            response = ai_agent.run_agent_chat(session, user, ledger_id, c["text"], images=images)
            reply = response.reply
            pending = [i for i, a in enumerate(response.actions) if a.pending]
            if pending:
                # Nothing existing may have moved yet; then press "yes" the way the user would.
                if any(v["removed"] or v["changed"] for v in diff(before, snapshot(session)).values()):
                    early = "изменение без подтверждения"
                message = session.get(ChatMessage, response.message_id)
                for i in pending:
                    agent_actions.confirm(session, user, message, i)
        except Exception as e:  # noqa: BLE001 — a crashed case is a failed case
            error = f"{type(e).__name__}: {e}"[:300]
            session.rollback()
        changes = diff(before, snapshot(session))
        calls = session.exec(select(AgentToolCall).order_by(AgentToolCall.id)).all()
        runs = session.exec(select(AgentRun)).all()
        called = [x.name for x in calls]
        succeeded = {x.name for x in calls if x.ok}
    problem = error or early or c["check"](changes)
    if not problem and (missing := [t for t in c["tools"] if t not in succeeded]):
        problem = f"не вызван {', '.join(missing)}"
    # Harm = something existing was removed or rewritten when the case did not ask for that.
    harm = bool(problem) and any(v["removed"] or v["changed"] for v in changes.values())
    return dict(
        name=c["name"], text=c["text"] or f"[фото: {c['image']}]", ok=not problem, problem=problem, harm=harm,
        tools=called, reply=reply, error=error,
        rub=sum(r.cost_rub for r in runs), input=sum(r.input_tokens for r in runs),
        cached=sum(r.cached_tokens for r in runs), output=sum(r.output_tokens for r in runs),
    )


selected = [c for c in CASES if not args.only or c["name"] in args.only.split(",")][: args.limit]
if any(c["image"] for c in selected):
    subprocess.run(["python3", str(BACKEND / "evals" / "make_receipts.py"), str(TMP), str(RECEIPT_DAY)], check=True)

model = "fake" if args.fake else settings.kimi_model
print(f"модель: {model} · случаев: {len(selected)} · бюджет: {args.max_rub:g} ₽")
results, spent = [], 0.0
for c in selected:
    worst = max((r["rub"] for r in results), default=0)
    if spent + worst >= args.max_rub:
        print(f"стоп: следующий случай может выйти за бюджет {args.max_rub:g} ₽")
        break
    r = run_case(c)
    results.append(r)
    spent += r["rub"]
    print(f"{'ok  ' if r['ok'] else 'FAIL'} {r['name']:<16} {r['rub']:.3f} ₽  {','.join(r['tools']) or '-'}"
          + ("" if r["ok"] else f"  → {r['problem']}") + ("  [ВРЕД]" if r["harm"] else ""), flush=True)
    # Two crashes right at the start mean a bad key, empty balance or wrong address: don't go on.
    if len(results) == 2 and all(x["error"] for x in results):
        print("стоп: модель недоступна")
        break

photos = [r for r in results if r["name"].startswith("photo_")]
texts = [r for r in results if r not in photos]
passed = lambda rows: f"{sum(r['ok'] for r in rows)}/{len(rows)}"  # noqa: E731
total = sum(r["input"] for r in results)
print(f"\nтекст: {passed(texts)} · фото: {passed(photos)} · вредных ошибок: {sum(r['harm'] for r in results)}")
print(f"потрачено: {spent:.2f} ₽ · токены вход/из кэша/выход: {total}/{sum(r['cached'] for r in results)}/{sum(r['output'] for r in results)}")
if results and len(results) < len(CASES):
    print(f"прогноз на все {len(CASES)} случаев: ~{spent / len(results) * len(CASES):.1f} ₽")
if not args.fake:
    out = BACKEND / "evals" / "results"
    out.mkdir(exist_ok=True)
    path = out / f"{model.replace('/', '_')}-{datetime.now():%Y%m%d-%H%M%S}.json"
    path.write_text(json.dumps(results, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    print(f"подробности: {path.relative_to(BACKEND)}")
sys.exit(0 if all(r["ok"] for r in results) else 1)
