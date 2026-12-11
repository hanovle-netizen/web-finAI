"""Коды ошибок API.

Любая ошибка сервера приходит в виде {"code": "...", "detail": ...}:
code — постоянный машинный код из этого реестра, detail — текст для человека
(для VALIDATION_ERROR это список полей в формате FastAPI).
Таблица в docs/error-codes.md строится из реестра: python -m scripts.error_codes_doc
"""

import logging
from enum import Enum

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class ErrorCode(Enum):
    # (HTTP-статус, текст по умолчанию)
    AUTH_REQUIRED = (401, "Требуется вход в аккаунт")
    AUTH_TOKEN_INVALID = (401, "Не удалось подтвердить учётные данные")
    AUTH_INVALID_CREDENTIALS = (401, "Неверный логин или пароль")
    AUTH_WRONG_PASSWORD = (401, "Текущий пароль неверен")
    AUTH_REGISTRATION_CLOSED = (403, "Это личное приложение уже привязано к аккаунту")
    AUTH_TOO_MANY_ATTEMPTS = (429, "Слишком много неудачных попыток входа, повторите позже")
    AUTH_DEMO_READONLY = (403, "В демо-версии пароль изменить нельзя")

    LEDGER_NOT_FOUND = (404, "Раздел не найден")
    LEDGER_DEFAULT_DELETE = (400, "Нельзя удалить раздел по умолчанию")
    LEDGER_NOT_EMPTY = (400, "В разделе есть данные, удаление нужно подтвердить")

    PROJECT_NOT_FOUND = (404, "Проект не найден")

    CATEGORY_NOT_FOUND = (404, "Категория не найдена")
    CATEGORY_TYPE_MISMATCH = (400, "Тип категории не совпадает с типом операции")
    CATEGORY_DEFAULT_DELETE = (400, "Нельзя удалить стандартную категорию")
    CATEGORY_IN_USE = (400, "В категории есть данные, выбери категорию для переноса")
    CATEGORY_TARGET_NOT_FOUND = (404, "Категория для переноса не найдена")
    CATEGORY_MOVE_TO_SELF = (400, "Нельзя перенести категорию саму в себя")
    CATEGORY_MOVE_TYPE_MISMATCH = (400, "Перенос возможен только в категорию того же типа")

    TRANSACTION_NOT_FOUND = (404, "Операция не найдена")
    BUDGET_NOT_FOUND = (404, "Бюджет не найден")
    PLAN_NOT_FOUND = (404, "План не найден")
    RECURRING_TASK_NOT_FOUND = (404, "Правило не найдено")
    NOTE_NOT_FOUND = (404, "Заметка не найдена")

    CHAT_MESSAGE_NOT_FOUND = (404, "Сообщение не найдено")
    CHAT_ACTION_NOT_FOUND = (404, "Действие не найдено")
    CHAT_ACTION_CONFLICT = (409, "Действие уже обработано или запись изменилась")
    CHAT_IMAGE_NOT_FOUND = (404, "Фото не найдено")

    BANK_OPERATION_NOT_FOUND = (404, "Операция не найдена")
    BANK_OPERATION_PROCESSED = (400, "Операция уже обработана")
    BANK_CATEGORY_MISMATCH = (400, "Категория не подходит по типу операции")
    BANK_UNAVAILABLE = (502, "Банк не ответил на запрос выписки")

    VALIDATION_ERROR = (422, "Неверные данные запроса")
    ROUTE_NOT_FOUND = (404, "Такого адреса нет")
    METHOD_NOT_ALLOWED = (405, "Метод не поддерживается")
    HTTP_ERROR = (400, "Ошибка запроса")
    INTERNAL_ERROR = (500, "Внутренняя ошибка сервера")

    @property
    def status(self) -> int:
        return self.value[0]

    @property
    def message(self) -> str:
        return self.value[1]


class AppError(StarletteHTTPException):
    """Ошибка приложения с кодом из реестра. Статус берётся из кода."""

    def __init__(self, code: ErrorCode, detail: str | None = None, headers: dict[str, str] | None = None):
        if code.status == 401 and headers is None:
            headers = {"WWW-Authenticate": "Bearer"}
        super().__init__(status_code=code.status, detail=detail or code.message, headers=headers)
        self.code = code


def _response(code: ErrorCode, detail, status: int | None = None, headers=None) -> JSONResponse:
    return JSONResponse(
        {"code": code.name, "detail": detail}, status_code=status or code.status, headers=headers
    )


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    def on_http_error(request: Request, exc: StarletteHTTPException):
        if isinstance(exc, AppError):
            return _response(exc.code, exc.detail, headers=exc.headers)
        # Ошибки самого фреймворка: нет токена, нет маршрута, не тот метод.
        code = {
            401: ErrorCode.AUTH_REQUIRED,
            404: ErrorCode.ROUTE_NOT_FOUND,
            405: ErrorCode.METHOD_NOT_ALLOWED,
        }.get(exc.status_code, ErrorCode.HTTP_ERROR)
        return _response(code, code.message, status=exc.status_code, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    def on_validation_error(request: Request, exc: RequestValidationError):
        # Введённые значения (в том числе пароль) обратно не отдаём.
        errors = [{k: v for k, v in e.items() if k not in ("input", "ctx")} for e in exc.errors()]
        return _response(ErrorCode.VALIDATION_ERROR, jsonable_encoder(errors))

    @app.exception_handler(Exception)
    def on_unhandled(request: Request, exc: Exception):
        logger.error("unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return _response(ErrorCode.INTERNAL_ERROR, ErrorCode.INTERNAL_ERROR.message)
