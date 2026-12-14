from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import hash_password
from app.config import get_settings
from app.models import User


async def seed_initial_users(db: AsyncSession) -> None:
    count_res = await db.execute(select(func.count(User.id)))
    if (count_res.scalar() or 0) > 0:
        return

    settings = get_settings()
    seed_defs = [
        (
            settings.seed_user_1_username,
            settings.seed_user_1_name,
            settings.seed_user_1_email,
            settings.seed_user_1_password,
            settings.seed_user_1_role,
        ),
        (
            settings.seed_user_2_username,
            settings.seed_user_2_name,
            settings.seed_user_2_email,
            settings.seed_user_2_password,
            settings.seed_user_2_role,
        ),
        (
            settings.seed_user_3_username,
            settings.seed_user_3_name,
            settings.seed_user_3_email,
            settings.seed_user_3_password,
            settings.seed_user_3_role,
        ),
    ]

    for username, full_name, email, password, role in seed_defs:
        user = User(
            username=username.strip().lower(),
            full_name=full_name.strip(),
            email=email.strip().lower(),
            role=role if role in ("supervisor", "collaborator") else "collaborator",
            hashed_password=hash_password(password),
            must_change_password=(password == "1234"),
            is_active=True,
        )
        db.add(user)

    await db.commit()
