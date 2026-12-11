"""Ограничение неудачных попыток входа с одного адреса (память процесса)."""

import time

from app.core.errors import AppError, ErrorCode

MAX_FAILURES = 5
WINDOW_SECONDS = 15 * 60
_failures: dict[str, list[float]] = {}


def _recent(key: str) -> list[float]:
    border = time.monotonic() - WINDOW_SECONDS
    items = [t for t in _failures.get(key, []) if t > border]
    if items:
        _failures[key] = items
    else:
        _failures.pop(key, None)
    return items


def check_login_allowed(key: str) -> None:
    if len(_recent(key)) >= MAX_FAILURES:
        raise AppError(ErrorCode.AUTH_TOO_MANY_ATTEMPTS)


def record_login_failure(key: str) -> None:
    _failures[key] = _recent(key) + [time.monotonic()]


def reset_login_failures(key: str) -> None:
    _failures.pop(key, None)
