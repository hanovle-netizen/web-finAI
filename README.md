# СчитAI

В корне репозитория веб-клиент, в [backend/](backend/) сервер, в [docs/error-codes.md](docs/error-codes.md) коды ошибок.

## Веб-клиент

Веб-версия приложения учёта личных финансов с ИИ-ассистентом. Vue 3 (`<script setup>`) и
TypeScript (`strict`), Vue Router, Pinia, сборка Vite. Готовых библиотек интерфейса нет: диалоги,
календарь и графики — свои компоненты. Интерфейс повторяет мобильное приложение на Flutter.

Сервер на FastAPI лежит в `backend/`, связь по REST API.

## Запуск

```
npm install
VITE_API_URL=http://localhost:8000 npm run dev
npm run build        # проверка типов и сборка в dist/
```

## Устройство

| Папка или файл | Что внутри |
|---|---|
| `src/views/` | экраны, по одному на маршрут |
| `src/components/` | кнопки и поля, графики, шторки и диалоги, части экранов |
| `src/stores/` | состояние Pinia: вход и разделы, деньги, заметки, чат, окна |
| `src/composables/` | общая логика: сжатие фото, значки категорий, подписи, повторы |
| `src/router.ts` | вкладки и вложенные экраны |
| `src/api.ts` | запросы к API, коды ошибок |

## Тесты

```
npm test             # Vitest: функции, запросы, сторы, компоненты и экраны
npm run coverage     # то же с отчётом о покрытии и порогами
npm run test:e2e     # Playwright: браузер и настоящий сервер на временной базе
```

Для `test:e2e` нужен Google Chrome и зависимости сервера в `backend/.venv` (другой интерпретатор
задаётся переменной `PYTHON`). Сценарий с настоящим ИИ по умолчанию пропускается; он включается
переменной `E2E_AI=1` и требует сервера с ключом модели.

## Сервер

FastAPI, SQLModel, SQLite. Ошибки приходят в формате `{"code", "detail"}`, список кодов в `docs/error-codes.md`.

```
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # вписать SECRET_KEY и ключ ИИ
uvicorn app.main:app --port 8000
python3 -m unittest discover -s tests
```

Тесты сервера работают на временной базе, банк и модель ИИ в них подменены. Покрытие:
`pip install coverage && coverage run --source=app -m unittest discover -s tests && coverage report`.
