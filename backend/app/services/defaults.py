from sqlmodel import Session

from app.models.models import Category

DEFAULT_CATEGORIES: list[tuple[str, str, str, str]] = [
    # name, type, icon, color
    ("Продукты", "expense", "shopping_cart", "#00B894"),
    ("Кафе и рестораны", "expense", "cafe", "#E17055"),
    ("Транспорт", "expense", "car", "#0984E3"),
    ("Жильё и коммуналка", "expense", "home", "#6C5CE7"),
    ("Здоровье", "expense", "health", "#D63031"),
    ("Одежда", "expense", "clothing", "#FD79A8"),
    ("Развлечения", "expense", "gaming", "#FDCB6E"),
    ("Подписки", "expense", "subscriptions", "#A29BFE"),
    ("Образование", "expense", "books", "#00CEC9"),
    ("Вредные привычки", "expense", "bad_habits", "#636E72"),
    ("Прочие траты", "expense", "receipt", "#B2BEC3"),
    ("Зарплата", "income", "work", "#00B894"),
    ("Фриланс", "income", "freelance", "#0984E3"),
    ("Подарки", "income", "gift", "#FD79A8"),
    ("Прочий доход", "income", "money", "#FDCB6E"),
]


def seed_default_categories(session: Session, user_id: int) -> None:
    for name, type_, icon, color in DEFAULT_CATEGORIES:
        session.add(
            Category(
                user_id=user_id,
                name=name,
                type=type_,
                icon=icon,
                color=color,
                is_default=True,
            )
        )
    session.commit()
