from datetime import date, datetime, timezone
from typing import Any, Optional

import httpx

from app.core.config import settings

STATEMENT_URL = "https://business.tbank.ru/openapi/api/v1/statement"


class TinkoffApiError(RuntimeError):
    pass


def fetch_statement(date_from: date, date_to: Optional[date] = None) -> list[dict[str, Any]]:
    """Pulls every operation on the configured T-Business account for [date_from, date_to),
    following `nextCursor` pagination (developer.tbank.ru/docs/api/get-api-v-1-statement).
    That page documents the query params and auth precisely, but not the operation object's
    fields beyond nextCursor — see normalize_operation() below for the one place to fix
    field names once a real response has been seen with a live token."""
    if not settings.tinkoff_api_token or not settings.tinkoff_account_number:
        raise TinkoffApiError("TINKOFF_API_TOKEN / TINKOFF_ACCOUNT_NUMBER не заданы в .env")

    headers = {"Authorization": f"Bearer {settings.tinkoff_api_token}"}
    params: dict[str, Any] = {
        "accountNumber": settings.tinkoff_account_number,
        "from": datetime.combine(date_from, datetime.min.time()).replace(tzinfo=timezone.utc).isoformat(),
        "limit": 1000,
    }
    if date_to:
        params["to"] = datetime.combine(date_to, datetime.min.time()).replace(tzinfo=timezone.utc).isoformat()

    operations: list[dict[str, Any]] = []
    cursor: Optional[str] = None
    with httpx.Client(timeout=20) as client:
        while True:
            page_params = dict(params)
            if cursor:
                page_params["cursor"] = cursor
            resp = client.get(STATEMENT_URL, headers=headers, params=page_params)
            if resp.status_code != 200:
                raise TinkoffApiError(f"T-API вернул {resp.status_code}: {resp.text[:500]}")
            data = resp.json()
            page = data.get("operations") or data.get("items") or data.get("data") or []
            operations.extend(page)
            cursor = data.get("nextCursor")
            if not cursor:
                break
    return operations


def _num(op: dict, *keys: str) -> float:
    for key in keys:
        value = op.get(key)
        if value not in (None, ""):
            return float(value)
    return 0.0


def normalize_operation(op: dict[str, Any]) -> dict[str, Any]:
    """Maps one raw T-API operation into the shape BankOperation needs. Field names are
    best-effort from T-Business's "Операции по счету" product description, not a published
    schema — if a live response uses different keys, this is the one place to fix."""
    debit = _num(op, "debit", "debitAmount")
    credit = _num(op, "credit", "creditAmount")
    is_income = credit > 0
    raw_date = op.get("docDate") or op.get("trxnPostDate") or op.get("authorizationDate") or op.get("chargeDate")
    return {
        "external_id": str(op.get("operationId") or op.get("id") or ""),
        "date": raw_date,
        "amount": credit if is_income else debit,
        "type": "income" if is_income else "expense",
        "counterparty": op.get("payerName") or op.get("payeeName") or op.get("counterpartyName"),
        "purpose": op.get("payPurpose") or op.get("description"),
    }
