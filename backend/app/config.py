from functools import lru_cache
from typing import List
from cryptography.fernet import Fernet
from pydantic_settings import BaseSettings, SettingsConfigDict


_DEV_FERNET_FALLBACK = Fernet.generate_key().decode()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    crm_env: str = "development"
    database_url: str = "sqlite+aiosqlite:///./crm_dev.db"
    crm_secret_key: str = "dev-secret-key-please-change-in-production-32bytes"
    crm_jwt_ttl_seconds: int = 43200
    crm_encryption_key: str = ""
    cors_origins: str = "http://localhost:3000,http://localhost:8080"

    # Seed users (3 team members)
    seed_user_1_username: str = "secgeneral"
    seed_user_1_name: str = "Secretario General"
    seed_user_1_email: str = "secgeneral@supersociedades.gov.co"
    seed_user_1_password: str = "SecGen2026!"
    seed_user_1_role: str = "supervisor"

    seed_user_2_username: str = "admincrm"
    seed_user_2_name: str = "Coordinación Secretaría General"
    seed_user_2_email: str = "coordinacion@supersociedades.gov.co"
    seed_user_2_password: str = "Admin2026!"
    seed_user_2_role: str = "supervisor"

    seed_user_3_username: str = "colaborador"
    seed_user_3_name: str = "Colaborador Secretaría General"
    seed_user_3_email: str = "colaborador@supersociedades.gov.co"
    seed_user_3_password: str = "Colab2026!"
    seed_user_3_role: str = "collaborator"

    # Optional Azure OpenAI
    azure_openai_endpoint: str = ""
    azure_openai_api_key: str = ""
    azure_openai_deployment: str = ""
    azure_openai_api_version: str = "2024-08-01-preview"

    # Optional Microsoft Graph OAuth
    ms_graph_client_id: str = ""
    ms_graph_tenant_id: str = ""
    ms_graph_client_secret: str = ""
    ms_graph_redirect_uri: str = ""

    # Optional SMTP alerts
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    @property
    def effective_encryption_key(self) -> str:
        if self.crm_encryption_key:
            return self.crm_encryption_key
        if self.crm_env == "production":
            raise RuntimeError("CRM_ENCRYPTION_KEY es obligatoria en producción")
        return _DEV_FERNET_FALLBACK

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def azure_openai_enabled(self) -> bool:
        return bool(self.azure_openai_endpoint and self.azure_openai_api_key and self.azure_openai_deployment)

    @property
    def ms_graph_enabled(self) -> bool:
        return bool(self.ms_graph_client_id and self.ms_graph_tenant_id)

    @property
    def smtp_enabled(self) -> bool:
        return bool(self.smtp_host and self.smtp_from)


@lru_cache
def get_settings() -> Settings:
    return Settings()
