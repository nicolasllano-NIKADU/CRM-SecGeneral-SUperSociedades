from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import hash_password, require_supervisor
from app.config import get_settings
from app.database import get_db
from app.models import User
from app.schemas import AdminResetPasswordRequest, UserPublic


router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/users", response_model=list[UserPublic])
async def admin_list_users(
    _: User = Depends(require_supervisor),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).order_by(User.id))
    return [UserPublic.model_validate(u) for u in res.scalars().all()]


@router.post("/users/{user_id}/reset-password")
async def admin_reset_password(
    user_id: int,
    payload: AdminResetPasswordRequest,
    _: User = Depends(require_supervisor),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).where(User.id == user_id))
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    user.hashed_password = hash_password(payload.new_password)
    user.must_change_password = True
    await db.commit()
    return {"message": f"Contraseña restablecida para {user.full_name}"}


@router.get("/integrations")
async def admin_integrations_status(_: User = Depends(require_supervisor)):
    settings = get_settings()
    return {
        "azure_openai_enabled": settings.azure_openai_enabled,
        "ms_graph_oauth_enabled": settings.ms_graph_enabled,
        "smtp_enabled": settings.smtp_enabled,
        "environment": settings.crm_env,
    }
