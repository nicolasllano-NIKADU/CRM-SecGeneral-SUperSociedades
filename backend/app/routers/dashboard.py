from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import Notification, TASK_STATUSES, Task, User
from app.routers.tasks import serialize_task
from app.schemas import DashboardSummary, DashboardUserWorkload, NotificationOut


router = APIRouter(prefix="/api", tags=["dashboard"])


def _ensure_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


@router.get("/dashboard/summary", response_model=DashboardSummary)
async def get_dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    soon_cutoff = now + timedelta(hours=48)
    week_cutoff = now - timedelta(days=7)

    tasks_res = await db.execute(
        select(Task).where(
            or_(
                Task.is_private.is_(False),
                Task.creator_id == current_user.id,
                Task.assignee_id == current_user.id,
                Task.assignees.any(User.id == current_user.id),
            )
        )
    )
    tasks = tasks_res.scalars().all()

    users_res = await db.execute(select(User).where(User.is_active.is_(True)).order_by(User.id))
    users = users_res.scalars().all()

    by_status = {s: 0 for s in TASK_STATUSES}
    by_category: dict[str, int] = {}
    overdue = 0
    due_soon = 0
    blocked = 0
    completed_week = 0
    urgent_list: list[Task] = []

    for t in tasks:
        by_status[t.status] = by_status.get(t.status, 0) + 1
        by_category[t.category] = by_category.get(t.category, 0) + 1
        due = _ensure_aware(t.due_date)
        completed = _ensure_aware(t.completed_at)

        if t.status == "bloqueada":
            blocked += 1
        if t.status == "completada" and completed and completed >= week_cutoff:
            completed_week += 1
        if t.status != "completada":
            is_overdue = bool(due and due < now)
            is_soon = bool(due and now <= due <= soon_cutoff)
            if is_overdue:
                overdue += 1
            elif is_soon:
                due_soon += 1
            if is_overdue or is_soon or t.priority == "urgente" or t.status == "bloqueada":
                urgent_list.append(t)

    workload: list[DashboardUserWorkload] = []
    for u in users:
        u_tasks = [
            t
            for t in tasks
            if t.assignee_id == u.id or any(a.id == u.id for a in (t.assignees or []))
        ]
        u_active = sum(1 for t in u_tasks if t.status != "completada")
        u_overdue = sum(
            1
            for t in u_tasks
            if t.status != "completada" and _ensure_aware(t.due_date) and _ensure_aware(t.due_date) < now
        )
        u_completed = sum(1 for t in u_tasks if t.status == "completada")
        workload.append(
            DashboardUserWorkload(
                user_id=u.id,
                full_name=u.full_name,
                role=u.role,
                active_count=u_active,
                overdue_count=u_overdue,
                completed_count=u_completed,
            )
        )

    urgent_list.sort(
        key=lambda x: (
            0 if (_ensure_aware(x.due_date) and _ensure_aware(x.due_date) < now) else 1,
            0 if x.priority == "urgente" else 1,
            _ensure_aware(x.due_date) or datetime.max.replace(tzinfo=timezone.utc),
        )
    )

    return DashboardSummary(
        total_active=sum(1 for t in tasks if t.status != "completada"),
        overdue=overdue,
        due_soon_48h=due_soon,
        blocked=blocked,
        completed_this_week=completed_week,
        by_status=by_status,
        by_category=by_category,
        by_user=workload,
        urgent_tasks=[serialize_task(t) for t in urgent_list[:8]],
    )


@router.get("/notifications", response_model=list[NotificationOut])
async def list_notifications(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Notification)
        .where(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(30)
    )
    return [NotificationOut.model_validate(n) for n in res.scalars().all()]


@router.post("/notifications/{notif_id}/read")
async def mark_notification_read(
    notif_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Notification).where(Notification.id == notif_id, Notification.user_id == current_user.id)
    )
    notif = res.scalar_one_or_none()
    if not notif:
        raise HTTPException(status_code=404, detail="Notificación no encontrada")
    notif.is_read = True
    await db.commit()
    return {"ok": True}


@router.post("/notifications/read-all")
async def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Notification).where(Notification.user_id == current_user.id, Notification.is_read.is_(False))
    )
    for n in res.scalars().all():
        n.is_read = True
    await db.commit()
    return {"ok": True}
