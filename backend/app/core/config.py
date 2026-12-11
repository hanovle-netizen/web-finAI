from pydantic_settings import BaseSettings, SettingsConfigDict


DEFAULT_SECRET_KEY = "change-me-to-a-random-secret"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    database_url: str = "sqlite:///./finance.db"
    chat_images_dir: str = "./chat_images"

    secret_key: str = DEFAULT_SECRET_KEY
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24 * 30

    kimi_api_key: str = ""
    kimi_base_url: str = "https://openrouter.ai/api/v1"
    kimi_model: str = "minimax/minimax-m3:free"

    # Rubles per 1M tokens, used only for the spending journal. Defaults are ProxyAPI's
    # gpt-4o-mini prices (December 2026) — update them together with kimi_model.
    ai_price_input_rub: float = 39
    ai_price_cached_rub: float = 20
    ai_price_output_rub: float = 155
    # The assistant stops answering once today's spending reaches this; 0 disables the limit.
    ai_daily_limit_rub: float = 15

    # Демо для показа: пароль общего аккаунта менять нельзя.
    demo_mode: bool = False
    # Адреса сайтов через запятую, которым браузер разрешит запросы к API.
    cors_origins: str = "*"

    tinkoff_api_token: str = ""
    tinkoff_account_number: str = ""


settings = Settings()


def check_settings(current: Settings) -> None:
    """С ключом по умолчанию любой может выписать себе токен — не запускаемся."""
    if current.secret_key == DEFAULT_SECRET_KEY or len(current.secret_key) < 16:
        raise RuntimeError("Задайте SECRET_KEY в backend/.env: случайная строка от 16 символов")
