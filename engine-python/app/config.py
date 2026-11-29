from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the CryptoPulse Python analytics engine."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "CryptoPulse Analytics Engine"
    market_mode: str = "hybrid"  # live | replay | hybrid
    redis_host: str = "localhost"
    redis_port: int = 6379
    coingecko_api_key: str = ""
    kafka_enabled: bool = False
    kafka_bootstrap_servers: str = "localhost:9092"
    cache_ttl_seconds: int = 15
    data_dir: Path = Path(__file__).resolve().parent.parent / "data" / "offline_sessions"

    # AI Quant Copilot (OpenRouter :free + BYOK)
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_api_key: str = ""
    openrouter_model: str = "openrouter/free"
    openrouter_site_url: str = "https://github.com/CristianEstebanGomez/cryptopulse"
    openrouter_app_name: str = "CryptoPulse"
    copilot_cache_ttl_seconds: int = 180
    copilot_demo_daily_limit: int = 15
    copilot_allow_paid_server_models: bool = False


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
