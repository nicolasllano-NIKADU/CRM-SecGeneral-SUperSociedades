import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import can_view_task, get_current_user
from app.database import get_db
from app.models import AuditLog, CatalogItem, Notification, Subtask, Task, TaskComment, User
from app.schemas import (
    AuditLogOut,
    CatalogsOut,
    CommentCreate,
    CommentOut,
    ExcelImportResult,
    SubtaskCreate,
    SubtaskOut,
    SubtaskUpdate,
    TaskCreate,
    TaskOut,
    TaskUpdate,
)
from app.services.excel_service import (
    build_excel_export,
    compute_task_alert,
    import_excel_workbook,
)


router = APIRouter(prefix="/api/tasks", tags=["tasks"])


def serialize_task(task: Task) -> TaskOut:
    assignee_users = list(task.assignees or [])
    if not assignee_users and task.assignee:
        assignee_users = [task.assignee]
    assignee_ids = [u.id for u in assignee_users]
    assignee_names = [u.full_name for u in assignee_users]
    return TaskOut(
        id=task.id,
        item_number=task.item_number,
        title=task.title,
        description=task.description,
        result=task.result or "",
        status=task.status,
        priority=task.priority,
        category=task.category,
        responsible_name=task.responsible_name or "",
        responsible_origin=task.responsible_origin or "",
        area=task.area or "",
        dependency=task.dependency or "",
        assigned_date=task.assigned_date,
        activity_origin=task.activity_origin or "",
        reference_code=task.reference_code,
        sort_order=task.sort_order,
        due_date=task.due_date,
        alert=compute_task_alert(task.status, task.due_date),
        is_private=task.is_private,
        creator_id=task.creator_id,
        creator_name=task.creator.full_name if task.creator else "Usuario",
        assignee_id=assignee_ids[0] if assignee_ids else task.assignee_id,
        assignee_name=", ".join(assignee_names) if assignee_names else (task.assignee.full_name if task.assignee else None),
        assignee_ids=assignee_ids,
        assignee_names=assignee_names,
        source_email_id=task.source_email_id,
        created_at=task.created_at,
        updated_at=task.updated_at,
        completed_at=task.completed_at,
        subtasks=[SubtaskOut.model_validate(s) for s in task.subtasks],
        comments=[
            CommentOut(
                id=c.id,
                task_id=c.task_id,
                author_id=c.author_id,
                author_name=c.author.full_name if c.author else "Usuario",
                content=c.content,
                created_at=c.created_at,
            )
            for c in task.comments
        ],
    )


async def _get_visible_task_or_404(task_id: int, user: User, db: AsyncSession) -> Task:
    res = await db.execute(select(Task).where(Task.id == task_id))
    task = res.scalar_one_or_none()
    if not task or not can_view_task(user, task):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tarea no encontrada")
    return task


def _apply_visibility_filter(stmt, user: User):
    return stmt.where(
        or_(
            Task.is_private.is_(False),
            Task.creator_id == user.id,
            Task.assignee_id == user.id,
            Task.assignees.any(User.id == user.id),
        )
    )


@router.get("", response_model=list[TaskOut])
async def list_tasks(
    status_filter: str | None = Query(default=None, alias="status"),
    priority: str | None = None,
    assignee_id: int | None = None,
    category: str | None = None,
    dependency: str | None = None,
    responsible: str | None = None,
    overdue: bool = False,
    no_due_date: bool = False,
    no_responsible: bool = False,
    search: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = _apply_visibility_filter(select(Task), current_user)
    if status_filter:
        stmt = stmt.where(Task.status == status_filter)
    if priority:
        stmt = stmt.where(Task.priority == priority)
    if assignee_id is not None:
        stmt = stmt.where(or_(Task.assignee_id == assignee_id, Task.assignees.any(User.id == assignee_id)))
    if category:
        stmt = stmt.where(Task.category == category)
    if dependency:
        stmt = stmt.where(Task.dependency == dependency)
    if responsible:
        stmt = stmt.where(Task.responsible_name.ilike(f"%{responsible.strip()}%"))
    if overdue:
        now = datetime.now(timezone.utc)
        stmt = stmt.where(Task.due_date.is_not(None), Task.due_date < now, Task.status != "cumplida")
    if no_due_date:
        stmt = stmt.where(Task.due_date.is_(None), Task.status != "cumplida")
    if no_responsible:
        stmt = stmt.where(or_(Task.responsible_name == "", Task.responsible_name.is_(None)))
    if search:
        like_term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Task.title.ilike(like_term),
                Task.description.ilike(like_term),
                Task.result.ilike(like_term),
                Task.responsible_name.ilike(like_term),
                Task.area.ilike(like_term),
                Task.dependency.ilike(like_term),
                Task.reference_code.ilike(like_term),
            )
        )
    stmt = stmt.order_by(Task.item_number.asc().nullslast(), Task.updated_at.desc(), Task.id.desc())
    res = await db.execute(stmt)
    return [serialize_task(t) for t in res.scalars().all()]


@router.get("/catalogs", response_model=CatalogsOut)
async def get_catalogs(
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(CatalogItem).order_by(CatalogItem.value.asc()))
    items = res.scalars().all()
    grouped: dict[str, list[str]] = {
        "dependency": [],
        "area": [],
        "responsible": [],
        "responsible_origin": [],
        "activity_origin": [],
    }
    for it in items:
        if it.kind in grouped:
            grouped[it.kind].append(it.value)
    return CatalogsOut(
        dependencies=grouped["dependency"],
        areas=grouped["area"],
        responsibles=grouped["responsible"],
        responsible_origins=grouped["responsible_origin"],
        activity_origins=grouped["activity_origin"],
    )


@router.post("/import-excel", response_model=ExcelImportResult)
async def import_tasks_excel(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    filename = (file.filename or "").lower()
    if not filename.endswith(".xlsx"):
        raise HTTPException(status_code=400, detail="Por favor sube un archivo Excel en formato .xlsx")
    data = await file.read()
    try:
        result = await import_excel_workbook(data, current_user, db)
        return ExcelImportResult(**result)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"No se pudo importar el archivo Excel: {exc}") from exc


@router.get("/export-excel")
async def export_tasks_excel(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = _apply_visibility_filter(select(Task), current_user).order_by(Task.item_number.asc().nullslast(), Task.id.asc())
    res = await db.execute(stmt)
    tasks = list(res.scalars().all())
    xlsx_bytes = build_excel_export(tasks)
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Tablero_Seguimiento_Secretaria_General.xlsx"'},
    )


@router.get("/export")
async def export_tasks_csv(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = _apply_visibility_filter(select(Task), current_user).order_by(Task.id.desc())
    res = await db.execute(stmt)
    tasks = res.scalars().all()

    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for clean Excel Spanish accents
    writer = csv.writer(buf)
    writer.writerow(
        [
            "ID",
            "Título",
            "Estado",
            "Prioridad",
            "Categoría",
            "Radicado/Referencia",
            "Responsable",
            "Creador",
            "Privada",
            "Fecha Límite",
            "Creada",
            "Completada",
        ]
    )
    for t in tasks:
        names = [u.full_name for u in (t.assignees or [])]
        if not names and t.assignee:
            names = [t.assignee.full_name]
        writer.writerow(
            [
                t.id,
                t.title,
                t.status,
                t.priority,
                t.category,
                t.reference_code or "",
                ", ".join(names) if names else "Sin asignar",
                t.creator.full_name if t.creator else "",
                "Sí" if t.is_private else "No",
                t.due_date.strftime("%Y-%m-%d %H:%M") if t.due_date else "",
                t.created_at.strftime("%Y-%m-%d %H:%M"),
                t.completed_at.strftime("%Y-%m-%d %H:%M") if t.completed_at else "",
            ]
        )
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="crm_secretaria_general_tareas.csv"'},
    )


async def _resolve_assignees(
    assignee_ids: list[int] | None,
    assignee_id: int | None,
    db: AsyncSession,
) -> list[User]:
    raw_ids = list(assignee_ids or [])
    if assignee_id is not None and assignee_id not in raw_ids:
        raw_ids.insert(0, assignee_id)
    dedup_ids = list(dict.fromkeys(raw_ids))
    if not dedup_ids:
        return []
    u_res = await db.execute(select(User).where(User.id.in_(dedup_ids), User.is_active.is_(True)))
    found = list(u_res.scalars().all())
    if len(found) != len(dedup_ids):
        raise HTTPException(status_code=400, detail="Uno o más responsables no son válidos")
    by_id = {u.id: u for u in found}
    return [by_id[uid] for uid in dedup_ids]


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    assignee_users = await _resolve_assignees(payload.assignee_ids, payload.assignee_id, db)

    now = datetime.now(timezone.utc)
    task = Task(
        item_number=payload.item_number,
        title=payload.title.strip(),
        description=payload.description.strip(),
        result=payload.result.strip(),
        status=payload.status,
        priority=payload.priority,
        category=(payload.dependency or payload.category or "Secretaría General").strip(),
        responsible_name=payload.responsible_name.strip(),
        responsible_origin=payload.responsible_origin.strip(),
        area=payload.area.strip(),
        dependency=payload.dependency.strip(),
        assigned_date=payload.assigned_date or now,
        activity_origin=payload.activity_origin.strip(),
        reference_code=payload.reference_code.strip() if payload.reference_code else None,
        sort_order=payload.sort_order,
        due_date=payload.due_date,
        is_private=payload.is_private,
        creator_id=current_user.id,
        assignee_id=assignee_users[0].id if assignee_users else None,
        assignees=assignee_users,
        completed_at=now if payload.status == "cumplida" else None,
    )
    db.add(task)
    await db.flush()

    db.add(
        AuditLog(
            task_id=task.id,
            actor_id=current_user.id,
            action="created",
            changes_json={
                "status": task.status,
                "priority": task.priority,
                "assignee_ids": [u.id for u in assignee_users],
                "is_private": task.is_private,
            },
        )
    )

    for u in assignee_users:
        if u.id != current_user.id:
            db.add(
                Notification(
                    user_id=u.id,
                    task_id=task.id,
                    message=f"{current_user.full_name} te asignó la tarea: {task.title}",
                )
            )

    await db.commit()
    await db.refresh(task)
    return serialize_task(task)


@router.get("/{task_id}", response_model=TaskOut)
async def get_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    task = await _get_visible_task_or_404(task_id, current_user, db)
    return serialize_task(task)


@router.patch("/{task_id}", response_model=TaskOut)
async def update_task(
    task_id: int,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    task = await _get_visible_task_or_404(task_id, current_user, db)
    changes: dict[str, dict] = {}
    action = "edited"

    if payload.title is not None and payload.title.strip() != task.title:
        changes["title"] = {"from": task.title, "to": payload.title.strip()}
        task.title = payload.title.strip()
    if payload.description is not None and payload.description.strip() != task.description:
        changes["description"] = {"from": task.description[:80], "to": payload.description.strip()[:80]}
        task.description = payload.description.strip()
    if payload.result is not None and payload.result.strip() != (task.result or ""):
        changes["result"] = {"from": (task.result or "")[:80], "to": payload.result.strip()[:80]}
        task.result = payload.result.strip()
    if payload.status is not None and payload.status != task.status:
        changes["status"] = {"from": task.status, "to": payload.status}
        task.status = payload.status
        task.completed_at = datetime.now(timezone.utc) if payload.status == "cumplida" else None
        action = "status_changed"
    if payload.priority is not None and payload.priority != task.priority:
        changes["priority"] = {"from": task.priority, "to": payload.priority}
        task.priority = payload.priority
    if payload.category is not None and payload.category != task.category:
        changes["category"] = {"from": task.category, "to": payload.category}
        task.category = payload.category
    if payload.responsible_name is not None and payload.responsible_name.strip() != (task.responsible_name or ""):
        changes["responsible_name"] = {"from": task.responsible_name, "to": payload.responsible_name.strip()}
        task.responsible_name = payload.responsible_name.strip()
    if payload.responsible_origin is not None and payload.responsible_origin.strip() != (task.responsible_origin or ""):
        changes["responsible_origin"] = {"from": task.responsible_origin, "to": payload.responsible_origin.strip()}
        task.responsible_origin = payload.responsible_origin.strip()
    if payload.area is not None and payload.area.strip() != (task.area or ""):
        changes["area"] = {"from": task.area, "to": payload.area.strip()}
        task.area = payload.area.strip()
    if payload.dependency is not None and payload.dependency.strip() != (task.dependency or ""):
        changes["dependency"] = {"from": task.dependency, "to": payload.dependency.strip()}
        task.dependency = payload.dependency.strip()
        if task.dependency:
            task.category = task.dependency[:120]
    if payload.activity_origin is not None and payload.activity_origin.strip() != (task.activity_origin or ""):
        changes["activity_origin"] = {"from": task.activity_origin, "to": payload.activity_origin.strip()}
        task.activity_origin = payload.activity_origin.strip()
    if payload.assigned_date is not None and payload.assigned_date != task.assigned_date:
        changes["assigned_date"] = {"from": str(task.assigned_date), "to": str(payload.assigned_date)}
        task.assigned_date = payload.assigned_date
    if payload.reference_code is not None and payload.reference_code != task.reference_code:
        changes["reference_code"] = {"from": task.reference_code, "to": payload.reference_code}
        task.reference_code = payload.reference_code or None
    if payload.clear_due_date:
        changes["due_date"] = {"from": str(task.due_date), "to": None}
        task.due_date = None
    elif payload.due_date is not None and payload.due_date != task.due_date:
        changes["due_date"] = {"from": str(task.due_date), "to": str(payload.due_date)}
        task.due_date = payload.due_date
    if payload.is_private is not None and payload.is_private != task.is_private:
        changes["is_private"] = {"from": task.is_private, "to": payload.is_private}
        task.is_private = payload.is_private

    if payload.unassign:
        if task.assignee_id is not None or task.assignees:
            changes["assignee_ids"] = {"from": [u.id for u in task.assignees], "to": []}
            task.assignee_id = None
            task.assignees = []
            action = "reassigned"
    elif payload.assignee_ids is not None:
        prev_ids = [u.id for u in (task.assignees or [])]
        new_users = await _resolve_assignees(payload.assignee_ids, None, db)
        new_ids = [u.id for u in new_users]
        if set(new_ids) != set(prev_ids):
            changes["assignee_ids"] = {"from": prev_ids, "to": new_ids}
            task.assignees = new_users
            task.assignee_id = new_ids[0] if new_ids else None
            action = "reassigned"
            for u in new_users:
                if u.id not in prev_ids and u.id != current_user.id:
                    db.add(
                        Notification(
                            user_id=u.id,
                            task_id=task.id,
                            message=f"{current_user.full_name} te asignó la tarea: {task.title}",
                        )
                    )
    elif payload.assignee_id is not None and payload.assignee_id != task.assignee_id:
        new_users = await _resolve_assignees([payload.assignee_id], None, db)
        changes["assignee_id"] = {"from": task.assignee_id, "to": payload.assignee_id}
        task.assignees = new_users
        task.assignee_id = payload.assignee_id
        action = "reassigned"
        if payload.assignee_id != current_user.id:
            db.add(
                Notification(
                    user_id=payload.assignee_id,
                    task_id=task.id,
                    message=f"{current_user.full_name} te asignó la tarea: {task.title}",
                )
            )

    if changes:
        task.updated_at = datetime.now(timezone.utc)
        db.add(
            AuditLog(
                task_id=task.id,
                actor_id=current_user.id,
                action=action,
                changes_json=changes,
            )
        )
        await db.commit()
        await db.refresh(task)

    return serialize_task(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    task = await _get_visible_task_or_404(task_id, current_user, db)
    if current_user.role != "supervisor" and task.creator_id != current_user.id:
        raise HTTPException(status_code=403, detail="Solo el creador o un supervisor puede eliminar la tarea")
    await db.delete(task)
    await db.commit()


@router.post("/{task_id}/subtasks", response_model=SubtaskOut, status_code=status.HTTP_201_CREATED)
async def add_subtask(
    task_id: int,
    payload: SubtaskCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    task = await _get_visible_task_or_404(task_id, current_user, db)
    sub = Subtask(task_id=task.id, title=payload.title.strip(), position=payload.position)
    db.add(sub)
    db.add(
        AuditLog(
            task_id=task.id,
            actor_id=current_user.id,
            action="subtask_added",
            changes_json={"title": sub.title},
        )
    )
    await db.commit()
    await db.refresh(sub)
    return SubtaskOut.model_validate(sub)


@router.patch("/{task_id}/subtasks/{subtask_id}", response_model=SubtaskOut)
async def update_subtask(
    task_id: int,
    subtask_id: int,
    payload: SubtaskUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_visible_task_or_404(task_id, current_user, db)
    res = await db.execute(select(Subtask).where(Subtask.id == subtask_id, Subtask.task_id == task_id))
    sub = res.scalar_one_or_none()
    if not sub:
        raise HTTPException(status_code=404, detail="Subtarea no encontrada")
    if payload.title is not None:
        sub.title = payload.title.strip()
    if payload.is_done is not None:
        sub.is_done = payload.is_done
    if payload.position is not None:
        sub.position = payload.position
    db.add(
        AuditLog(
            task_id=task_id,
            actor_id=current_user.id,
            action="subtask_updated",
            changes_json={"subtask_id": sub.id, "title": sub.title, "is_done": sub.is_done},
        )
    )
    await db.commit()
    await db.refresh(sub)
    return SubtaskOut.model_validate(sub)


@router.delete("/{task_id}/subtasks/{subtask_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_subtask(
    task_id: int,
    subtask_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_visible_task_or_404(task_id, current_user, db)
    res = await db.execute(select(Subtask).where(Subtask.id == subtask_id, Subtask.task_id == task_id))
    sub = res.scalar_one_or_none()
    if not sub:
        raise HTTPException(status_code=404, detail="Subtarea no encontrada")
    await db.delete(sub)
    await db.commit()


@router.post("/{task_id}/comments", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
async def add_comment(
    task_id: int,
    payload: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    task = await _get_visible_task_or_404(task_id, current_user, db)
    comment = TaskComment(task_id=task.id, author_id=current_user.id, content=payload.content.strip())
    db.add(comment)
    db.add(
        AuditLog(
            task_id=task.id,
            actor_id=current_user.id,
            action="commented",
            changes_json={"preview": comment.content[:120]},
        )
    )
    target_user_id = task.assignee_id if task.assignee_id and task.assignee_id != current_user.id else (
        task.creator_id if task.creator_id != current_user.id else None
    )
    if target_user_id:
        db.add(
            Notification(
                user_id=target_user_id,
                task_id=task.id,
                message=f"{current_user.full_name} comentó en '{task.title}'",
            )
        )
    await db.commit()
    await db.refresh(comment)
    return CommentOut(
        id=comment.id,
        task_id=comment.task_id,
        author_id=comment.author_id,
        author_name=current_user.full_name,
        content=comment.content,
        created_at=comment.created_at,
    )


@router.get("/{task_id}/audit", response_model=list[AuditLogOut])
async def get_task_audit(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_visible_task_or_404(task_id, current_user, db)
    res = await db.execute(
        select(AuditLog).where(AuditLog.task_id == task_id).order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
    )
    return [
        AuditLogOut(
            id=a.id,
            task_id=a.task_id,
            actor_id=a.actor_id,
            actor_name=a.actor.full_name if a.actor else "Sistema",
            action=a.action,
            changes_json=a.changes_json,
            created_at=a.created_at,
        )
        for a in res.scalars().all()
    ]
