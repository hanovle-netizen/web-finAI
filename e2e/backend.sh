#!/usr/bin/env bash
# Демо-сервер для сквозных тестов: временная база с выдуманными данными, без ключа ИИ.
# Нужен Python с зависимостями сервера: backend/.venv или переменная PYTHON.
set -euo pipefail
cd "$(dirname "$0")/../backend"
PYTHON="${PYTHON:-.venv/bin/python}"
DIR="$(mktemp -d)"
export DATABASE_URL="sqlite:///$DIR/demo.db" CHAT_IMAGES_DIR="$DIR/images"
export SECRET_KEY="e2e-only-secret-key-0123456789" DEMO_PASSWORD="demo-pass-2026" KIMI_API_KEY=""
"$PYTHON" -m scripts.seed_demo
exec "$PYTHON" -m uvicorn app.main:app --port 8123
