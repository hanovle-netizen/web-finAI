"""Пишет таблицу кодов ошибок: python -m scripts.error_codes_doc"""

from pathlib import Path

from app.core.errors import ErrorCode

PATH = Path(__file__).resolve().parents[2] / "docs" / "error-codes.md"


def render() -> str:
    lines = [
        "# Коды ошибок API",
        "",
        "Каждая ошибка приходит в виде JSON:",
        "",
        '    {"code": "TRANSACTION_NOT_FOUND", "detail": "Операция не найдена"}',
        "",
        "`code` не меняется, по нему клиент принимает решения. `detail` показывается человеку и может",
        "уточняться (например, сколько записей мешают удалить раздел). Для `VALIDATION_ERROR` в `detail`",
        "лежит список полей с ошибками.",
        "",
        "Неудачный ответ ИИ-ассистента и исчерпанный дневной лимит не являются ошибками HTTP: приходит",
        "статус 200 с пояснением и `message_id: null`.",
        "",
        "| Код | HTTP | Когда |",
        "|---|---|---|",
    ]
    lines += [f"| `{c.name}` | {c.status} | {c.message} |" for c in ErrorCode]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    PATH.write_text(render(), encoding="utf-8")
    print(PATH)
