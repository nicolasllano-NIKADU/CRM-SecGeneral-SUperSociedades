from collections.abc import AsyncGenerator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from app.config import get_settings


class Base(DeclarativeBase):
    pass


def _build_engine():
    settings = get_settings()
    kwargs = {"echo": False, "future": True}
    if settings.database_url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        kwargs["pool_pre_ping"] = True
    return create_async_engine(settings.database_url, **kwargs)


engine = _build_engine()
AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session


async def init_db() -> None:
    from app import models  # noqa: F401
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Idempotent migration for existing SQLite/Postgres databases on the server
        new_task_cols = [
            ("item_number", "INTEGER"),
            ("result", "TEXT DEFAULT '' NOT NULL"),
            ("responsible_name", "VARCHAR(300) DEFAULT '' NOT NULL"),
            ("responsible_origin", "VARCHAR(120) DEFAULT '' NOT NULL"),
            ("area", "VARCHAR(200) DEFAULT '' NOT NULL"),
            ("dependency", "VARCHAR(200) DEFAULT '' NOT NULL"),
            ("assigned_date", "TIMESTAMP"),
            ("activity_origin", "VARCHAR(160) DEFAULT '' NOT NULL"),
            ("sort_order", "INTEGER"),
        ]
        for col_name, col_def in new_task_cols:
            try:
                await conn.execute(text(f"ALTER TABLE tasks ADD COLUMN {col_name} {col_def}"))
            except Exception:
                pass
        # Normalize legacy statuses to the 4 Excel states
        await conn.execute(text("UPDATE tasks SET status = 'en_curso' WHERE status IN ('en_progreso', 'en_revision')"))
        await conn.execute(text("UPDATE tasks SET status = 'suspendida' WHERE status = 'bloqueada'"))
        await conn.execute(text("UPDATE tasks SET status = 'cumplida' WHERE status = 'completada'"))
