"""Наполняет демо-базу выдуманными данными (каждый запуск — с нуля).

DEMO_PASSWORD=... DATABASE_URL=sqlite:////путь/demo.db CHAT_IMAGES_DIR=/путь/images \
    python -m scripts.seed_demo

Отказывается работать с любой базой, в имени файла которой нет "demo".
"""

import json
import os
import shutil
from datetime import date, time, timedelta
from pathlib import Path

from sqlmodel import Session, SQLModel, select

from app.core.config import settings
from app.core.db import engine, init_db
from app.core.security import hash_password
from app.models.models import (
    Budget,
    Category,
    ChatMessage,
    Ledger,
    LedgerMemory,
    Note,
    Project,
    RecurringPlan,
    RecurringTask,
    Transaction,
    User,
)
from app.services.defaults import seed_default_categories

LOGIN = "demo"


def month_day(months_ago: int, day: int) -> date:
    today = date.today()
    year, month = divmod(today.year * 12 + today.month - 1 - months_ago, 12)
    return date(year, month + 1, min(day, 28))


def main() -> None:
    database = Path(settings.database_url.removeprefix("sqlite:///"))
    if "demo" not in database.name:
        raise SystemExit(f"Это не демо-база: {database.name}. Ничего не меняю.")
    password = os.environ.get("DEMO_PASSWORD", "")
    if len(password) < 8:
        raise SystemExit("Задайте DEMO_PASSWORD (от 8 символов)")

    SQLModel.metadata.drop_all(engine)
    init_db()
    shutil.rmtree(settings.chat_images_dir, ignore_errors=True)
    today = date.today()

    with Session(engine) as s:
        user = User(username=LOGIN, hashed_password=hash_password(password))
        s.add(user)
        s.commit()
        seed_default_categories(s, user.id)
        uid = user.id
        home = Ledger(user_id=uid, name="Личное", kind="personal", is_default=True)
        biz = Ledger(user_id=uid, name="ИП", kind="business")
        s.add_all([home, biz])
        s.commit()
        cat = {c.name: c for c in s.exec(select(Category)).all()}
        house = Project(user_id=uid, ledger_id=biz.id, name="Дом на сутки")
        s.add(house)
        s.commit()

        def tx(ledger, name, amount, day, text=None, project=None):
            if day > today:
                return None
            row = Transaction(
                user_id=uid, ledger_id=ledger.id, category_id=cat[name].id, type=cat[name].type,
                amount=amount, date=day, description=text, project_id=project.id if project else None,
            )
            s.add(row)
            return row

        for back in range(5, -1, -1):
            k = 1 + (5 - back) * 0.04
            # Текущий месяц заметно дороже прошлых, чтобы на графике он расходился со средним.
            if back == 0:
                k *= 1.7
                tx(home, "Одежда", 5900, month_day(0, 4), "Зимняя куртка")
            tx(home, "Зарплата", 78000, month_day(back, 5), "Зарплата")
            tx(home, "Фриланс", 12000 + back * 900, month_day(back, 18), "Заказ на сайт")
            tx(home, "Жильё и коммуналка", 18500, month_day(back, 6), "Аренда комнаты")
            tx(home, "Подписки", 700, month_day(back, 10), "Домашний интернет")
            tx(home, "Подписки", 599, month_day(back, 3), "Музыка и кино")
            for i, day in enumerate((1, 4, 8, 11, 15, 19, 23, 27)):
                tx(home, "Продукты", round((1150 + i * 130) * k), month_day(back, day), "Пятёрочка")
            for day in (2, 7, 9, 14, 21):
                tx(home, "Кафе и рестораны", round(320 * k) + day * 7, month_day(back, day), "Кофе и обед")
            for day in (3, 10, 17, 24):
                tx(home, "Транспорт", 300 + day * 3, month_day(back, day), "Такси")
            tx(home, "Здоровье", 1400 + back * 150, month_day(back, 13), "Аптека")
            tx(home, "Развлечения", 1800 + back * 100, month_day(back, 20), "Кино с друзьями")
            tx(biz, "Фриланс", 42000 - back * 1500, month_day(back, 9), "Бронирования", house)
            tx(biz, "Прочие траты", 6500 + back * 200, month_day(back, 12), "Уборка и расходники", house)
        tx(home, "Кафе и рестораны", 450, today, "Кофе")

        period = today.strftime("%Y-%m")
        for name, amount in [("Продукты", 14000), ("Кафе и рестораны", 2500), ("Транспорт", 3000),
                             ("Подписки", 1500), ("Здоровье", 2000), ("Развлечения", 3000),
                             ("Жильё и коммуналка", 18500), ("Зарплата", 78000)]:
            s.add(Budget(user_id=uid, ledger_id=home.id, category_id=cat[name].id, period=period, planned_amount=amount))
        for name, amount, day, text in [("Жильё и коммуналка", 18500, 6, "Аренда комнаты"),
                                        ("Подписки", 700, 10, "Домашний интернет"),
                                        ("Подписки", 599, 3, "Музыка и кино"),
                                        ("Зарплата", 78000, 5, "Зарплата")]:
            s.add(RecurringPlan(user_id=uid, ledger_id=home.id, category_id=cat[name].id, type=cat[name].type,
                                amount=amount, day_of_month=day, description=text))

        for text, offset, status, priority, at in [
            ("Сдать лабораторную по вебу", 0, "in_progress", "high", time(18, 0)),
            ("Купить продукты на неделю", 1, "todo", "medium", None),
            ("Записаться к стоматологу", 3, "todo", "low", time(10, 30)),
            ("Оплатить интернет", -2, "done", "medium", None),
        ]:
            s.add(Note(user_id=uid, ledger_id=home.id, text=text, date=today + timedelta(days=offset),
                       time=at, is_task=True, status=status, priority=priority))
        s.add(Note(user_id=uid, ledger_id=home.id, title="Идея", text="Откладывать 10% с каждого заказа"))
        s.add(RecurringTask(user_id=uid, ledger_id=home.id, text="Проверить бюджет за неделю",
                            recur_type="weekly", recur_day=7, priority="medium"))

        s.add(LedgerMemory(user_id=uid, ledger_id=home.id,
                           summary="Такси относить в «Транспорт». Кофе на работе — «Кафе и рестораны». "
                                   "Зарплата приходит 5-го числа."))
        coffee = s.exec(select(Transaction).where(Transaction.description == "Кофе")).first()
        s.add(ChatMessage(user_id=uid, ledger_id=home.id, role="user", content="кофе 450"))
        s.add(ChatMessage(
            user_id=uid, ledger_id=home.id, role="assistant",
            content="Записал: кофе 450 ₽. На кафе в этом месяце уже больше половины плана.",
            actions_json=json.dumps([{"type": "add_transaction", "detail": "Трата: Кафе и рестораны — 450₽",
                                      "transaction_id": coffee.id}], ensure_ascii=False),
        ))
        s.add(ChatMessage(user_id=uid, ledger_id=home.id, role="user", content="сколько ушло на транспорт?"))
        s.add(ChatMessage(user_id=uid, ledger_id=home.id, role="assistant",
                          content="На транспорт в этом месяце ушло меньше, чем обычно к этому числу. Так держать!"))
        s.commit()
    print("Демо-данные готовы:", database)


if __name__ == "__main__":
    main()
