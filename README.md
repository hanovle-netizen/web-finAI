# СчитAI

В корне репозитория веб-клиент, в [backend/](backend/) сервер, в [docs/error-codes.md](docs/error-codes.md) коды ошибок.

## Веб-клиент

Веб-версия приложения учёта личных финансов с ИИ-ассистентом. Написана на TypeScript (`strict`)
без фреймворков и библиотек интерфейса: DOM, маршрутизация, состояние, календарь и графики — свои.
Vite используется только для сборки. Интерфейс повторяет мобильное приложение на Flutter.

Сервер на FastAPI лежит в `backend/`, связь по REST API.

## Запуск

```
npm install
VITE_API_URL=http://localhost:8000 npm run dev
npm run build        # проверка типов и сборка в dist/
```

## Устройство

| Файл | Что внутри |
|---|---|
| `src/dom.ts` | создание элементов и обновление дерева на месте |
| `src/api.ts` | запросы к API, коды ошибок |
| `src/state.ts` | состояние приложения |
| `src/screens/` | экраны |
| `src/ui/` | шторки, диалоги, переключатели, графики, значки |

## Сервер

FastAPI, SQLModel, SQLite. Ошибки приходят в формате `{"code", "detail"}`, список кодов в `docs/error-codes.md`.

```
cd backend
python3 -m venv venv && . venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # вписать SECRET_KEY и ключ ИИ
uvicorn app.main:app --port 8000
python3 -m unittest discover -s tests
```
