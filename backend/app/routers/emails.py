import asyncio
import hashlib
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import get_settings
from app.database import get_db
from app.models import AuditLog, EmailDraft, Notification, Task, User, UserMailConfig
from app.routers.tasks import _resolve_assignees, serialize_task
from app.schemas import (
    EmailDraftApproveRequest,
    EmailDraftOut,
    EmailIngestTextRequest,
    EmailSyncResponse,
    MailConfigOut,
    MailConfigTestRequest,
    MailConfigUpsert,
    TaskOut,
)
from app.services.email_connectors import (
    acquire_graph_app_token,
    decrypt_secret,
    encrypt_secret,
    fetch_graph_readonly,
    fetch_imap_readonly,
    test_graph_connection,
    test_imap_connection,
)
from app.services.email_extractor import (
    analyze_email_for_task,
    parse_eml_bytes,
    parse_msg_bytes,
)


router = APIRouter(prefix="/api/emails", tags=["emails"])


_APP_CREDENTIALS_SENTINEL = "__MS_GRAPH_APP_CLIENT_CREDENTIALS__"


def _has_graph_app_creds() -> bool:
    s = get_settings()
    return bool(s.ms_graph_tenant_id and s.ms_graph_client_id and s.ms_graph_client_secret)


def _config_to_out(cfg: UserMailConfig | None) -> MailConfigOut:
    app_ok = _has_graph_app_creds()
    if not cfg:
        return MailConfigOut(configured=False, graph_app_configured=app_ok)
    return MailConfigOut(
        configured=True,
        provider=cfg.provider,
        email_address=cfg.email_address,
        imap_host=cfg.imap_host,
        imap_port=cfg.imap_port,
        folder=cfg.folder,
        auto_sync_minutes=cfg.auto_sync_minutes,
        is_enabled=cfg.is_enabled,
        has_secret=bool(cfg.encrypted_secret),
        graph_app_configured=app_ok,
        last_sync_at=cfg.last_sync_at,
        last_error=cfg.last_error,
    )


@router.get("/config", response_model=MailConfigOut)
async def get_my_mail_config(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(UserMailConfig).where(UserMailConfig.user_id == current_user.id))
    return _config_to_out(res.scalar_one_or_none())


@router.put("/config", response_model=MailConfigOut)
async def upsert_my_mail_config(
    payload: MailConfigUpsert,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.provider == "imap" and not payload.imap_host:
        raise HTTPException(status_code=400, detail="Debes indicar el servidor IMAP (ej. outlook.office365.com)")

    res = await db.execute(select(UserMailConfig).where(UserMailConfig.user_id == current_user.id))
    cfg = res.scalar_one_or_none()

    if not cfg:
        secret_to_store = payload.secret
        if not secret_to_store:
            if payload.provider == "ms_graph" and _has_graph_app_creds():
                secret_to_store = _APP_CREDENTIALS_SENTINEL
            else:
                raise HTTPException(status_code=400, detail="Debes ingresar la contraseña de aplicación o token de acceso")
        cfg = UserMailConfig(
            user_id=current_user.id,
            provider=payload.provider,
            email_address=payload.email_address.strip(),
            imap_host=payload.imap_host.strip() if payload.imap_host else None,
            imap_port=payload.imap_port,
            encrypted_secret=encrypt_secret(secret_to_store),
            folder=payload.folder.strip() or "INBOX",
            auto_sync_minutes=payload.auto_sync_minutes,
            is_enabled=payload.is_enabled,
        )
        db.add(cfg)
    else:
        cfg.provider = payload.provider
        cfg.email_address = payload.email_address.strip()
        cfg.imap_host = payload.imap_host.strip() if payload.imap_host else None
        cfg.imap_port = payload.imap_port
        if payload.secret:
            cfg.encrypted_secret = encrypt_secret(payload.secret)
        elif payload.provider == "ms_graph" and _has_graph_app_creds():
            cfg.encrypted_secret = encrypt_secret(_APP_CREDENTIALS_SENTINEL)
        cfg.folder = payload.folder.strip() or "INBOX"
        cfg.auto_sync_minutes = payload.auto_sync_minutes
        cfg.is_enabled = payload.is_enabled
        cfg.last_error = None

    await db.commit()
    await db.refresh(cfg)
    return _config_to_out(cfg)


@router.delete("/config", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_mail_config(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(UserMailConfig).where(UserMailConfig.user_id == current_user.id))
    cfg = res.scalar_one_or_none()
    if cfg:
        await db.delete(cfg)
        await db.commit()


@router.post("/config/test")
async def test_my_mail_config(
    payload: MailConfigTestRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    secret = payload.secret
    if not secret:
        res = await db.execute(select(UserMailConfig).where(UserMailConfig.user_id == current_user.id))
        cfg = res.scalar_one_or_none()
        if cfg:
            secret = decrypt_secret(cfg.encrypted_secret)
        elif payload.provider == "ms_graph" and _has_graph_app_creds():
            secret = _APP_CREDENTIALS_SENTINEL
        else:
            raise HTTPException(status_code=400, detail="Ingresa la contraseña o token para probar la conexión")

    try:
        if payload.provider == "imap":
            if not payload.imap_host:
                raise HTTPException(status_code=400, detail="Falta el servidor IMAP")
            msg = await asyncio.to_thread(
                test_imap_connection,
                payload.imap_host.strip(),
                payload.imap_port,
                payload.email_address.strip(),
                secret,
                payload.folder.strip() or "INBOX",
            )
        else:
            if secret == _APP_CREDENTIALS_SENTINEL or (not payload.secret and _has_graph_app_creds()):
                s = get_settings()
                token = await acquire_graph_app_token(s.ms_graph_tenant_id, s.ms_graph_client_id, s.ms_graph_client_secret)
                msg = await test_graph_connection(token, user_email=payload.email_address.strip())
            else:
                msg = await test_graph_connection(secret)
        return {"ok": True, "message": msg}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Error al probar conexión solo lectura: {exc}") from exc


async def _create_draft_if_new(
    owner: User,
    mail_data: dict,
    team_names: list[str],
    db: AsyncSession,
    force_pending: bool = False,
) -> tuple[EmailDraft | None, bool, bool]:
    """
    Returns (draft_or_none, is_duplicate, is_actionable).
    """
    ext_id = (mail_data.get("external_message_id") or "").strip()
    if not ext_id:
        digest = hashlib.sha256(
            f"{mail_data.get('sender','')}|{mail_data.get('subject','')}|{mail_data.get('raw_body','')[:500]}".encode("utf-8")
        ).hexdigest()[:32]
        ext_id = f"manual-{digest}"

    existing = await db.execute(
        select(EmailDraft).where(
            EmailDraft.owner_id == owner.id,
            EmailDraft.external_message_id == ext_id,
        )
    )
    if existing.scalar_one_or_none():
        return None, True, False

    analysis = await analyze_email_for_task(
        subject=mail_data.get("subject", ""),
        sender=mail_data.get("sender", ""),
        body=mail_data.get("raw_body", ""),
        team_names=team_names,
    )
    is_actionable = bool(analysis.get("is_actionable", True))
    status_val = "pending_review" if (is_actionable or force_pending) else "discarded"

    draft = EmailDraft(
        owner_id=owner.id,
        external_message_id=ext_id[:250],
        sender=(mail_data.get("sender") or "")[:250],
        subject=(mail_data.get("subject") or "(Sin asunto)")[:390],
        received_at=mail_data.get("received_at"),
        raw_body=(mail_data.get("raw_body") or "")[:20000],
        is_actionable=is_actionable,
        action_reason=str(analysis.get("action_reason") or "")[:490],
        extracted_json=analysis,
        status=status_val,
    )
    db.add(draft)
    await db.flush()
    return draft, False, is_actionable


@router.post("/sync", response_model=EmailSyncResponse)
async def sync_my_mailbox(
    limit: int = Query(default=15, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(UserMailConfig).where(UserMailConfig.user_id == current_user.id))
    cfg = res.scalar_one_or_none()
    if not cfg or not cfg.is_enabled:
        raise HTTPException(status_code=400, detail="Primero configura y activa tu correo institucional")

    secret = decrypt_secret(cfg.encrypted_secret)
    try:
        if cfg.provider == "imap":
            if not cfg.imap_host:
                raise RuntimeError("Servidor IMAP no configurado")
            messages = await asyncio.to_thread(
                fetch_imap_readonly,
                cfg.imap_host,
                cfg.imap_port,
                cfg.email_address,
                secret,
                cfg.folder,
                limit,
            )
        else:
            if secret == _APP_CREDENTIALS_SENTINEL or _has_graph_app_creds():
                s = get_settings()
                token = await acquire_graph_app_token(s.ms_graph_tenant_id, s.ms_graph_client_id, s.ms_graph_client_secret)
                messages = await fetch_graph_readonly(token, limit=limit, user_email=cfg.email_address)
            else:
                messages = await fetch_graph_readonly(secret, limit=limit)
    except Exception as exc:
        cfg.last_error = str(exc)[:500]
        await db.commit()
        raise HTTPException(status_code=502, detail=f"Error al sincronizar correo (solo lectura): {exc}") from exc

    users_res = await db.execute(select(User.full_name).where(User.is_active.is_(True)))
    team_names = list(users_res.scalars().all())

    new_proposals = 0
    skipped_duplicates = 0
    non_actionable = 0

    for m in messages:
        draft, is_dup, is_act = await _create_draft_if_new(current_user, m, team_names, db, force_pending=False)
        if is_dup:
            skipped_duplicates += 1
        elif draft and is_act:
            new_proposals += 1
        else:
            non_actionable += 1

    cfg.last_sync_at = datetime.now(timezone.utc)
    cfg.last_error = None
    await db.commit()

    return EmailSyncResponse(
        scanned=len(messages),
        new_proposals=new_proposals,
        skipped_duplicates=skipped_duplicates,
        non_actionable=non_actionable,
        message=(
            f"Escaneados {len(messages)} correos sin marcar como leídos: "
            f"{new_proposals} propuesta(s) nueva(s) para el CRM."
        ),
    )


@router.post("/ingest", response_model=EmailDraftOut, status_code=status.HTTP_201_CREATED)
async def ingest_manual_email_text(
    payload: EmailIngestTextRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    users_res = await db.execute(select(User.full_name).where(User.is_active.is_(True)))
    team_names = list(users_res.scalars().all())

    unique_id = f"text-{hashlib.sha256((payload.sender + payload.subject + payload.body + str(datetime.now(timezone.utc))).encode()).hexdigest()[:24]}"
    mail_data = {
        "external_message_id": unique_id,
        "sender": payload.sender.strip(),
        "subject": payload.subject.strip(),
        "received_at": payload.received_at or datetime.now(timezone.utc),
        "raw_body": payload.body.strip(),
    }
    draft, _, _ = await _create_draft_if_new(current_user, mail_data, team_names, db, force_pending=True)
    await db.commit()
    await db.refresh(draft)
    return EmailDraftOut.model_validate(draft)


@router.post("/ingest-file", response_model=EmailDraftOut, status_code=status.HTTP_201_CREATED)
async def ingest_email_file(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    raw_bytes = await file.read()
    filename = (file.filename or "").lower()
    if filename.endswith(".eml"):
        mail_data = parse_eml_bytes(raw_bytes)
    elif filename.endswith(".msg"):
        try:
            mail_data = parse_msg_bytes(raw_bytes)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    else:
        raise HTTPException(status_code=400, detail="Formato no soportado. Usa archivos .eml o .msg")

    users_res = await db.execute(select(User.full_name).where(User.is_active.is_(True)))
    team_names = list(users_res.scalars().all())

    draft, is_dup, _ = await _create_draft_if_new(current_user, mail_data, team_names, db, force_pending=True)
    if is_dup:
        raise HTTPException(status_code=409, detail="Este correo ya fue procesado en tu bandeja de propuestas")
    await db.commit()
    await db.refresh(draft)
    return EmailDraftOut.model_validate(draft)


@router.get("/drafts", response_model=list[EmailDraftOut])
async def list_my_drafts(
    status_filter: str = Query(default="pending_review", alias="status"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(EmailDraft).where(EmailDraft.owner_id == current_user.id)
    if status_filter != "all":
        stmt = stmt.where(EmailDraft.status == status_filter)
    stmt = stmt.order_by(EmailDraft.created_at.desc(), EmailDraft.id.desc())
    res = await db.execute(stmt)
    return [EmailDraftOut.model_validate(d) for d in res.scalars().all()]


@router.post("/drafts/{draft_id}/approve", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def approve_draft_to_task(
    draft_id: int,
    payload: EmailDraftApproveRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(EmailDraft).where(EmailDraft.id == draft_id, EmailDraft.owner_id == current_user.id)
    )
    draft = res.scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=404, detail="Propuesta de correo no encontrada")
    if draft.status == "approved" and draft.created_task_id:
        raise HTTPException(status_code=409, detail="Esta propuesta ya fue convertida en tarea")

    extracted = draft.extracted_json or {}
    due_dt = payload.due_date
    if due_dt is None and extracted.get("suggested_due_date"):
        try:
            due_dt = datetime.fromisoformat(str(extracted["suggested_due_date"]).replace("Z", "+00:00"))
        except Exception:
            due_dt = None

    if payload.assignee_ids is not None or payload.assignee_id is not None:
        assignee_users = await _resolve_assignees(payload.assignee_ids, payload.assignee_id, db)
    else:
        assignee_users = [current_user]

    task = Task(
        title=(payload.title or extracted.get("title") or draft.subject)[:235],
        description=payload.description if payload.description is not None else (extracted.get("description") or draft.raw_body[:1500]),
        status="pendiente",
        priority=payload.priority or extracted.get("priority") or "media",
        category=payload.category or extracted.get("category") or "General",
        reference_code=payload.reference_code if payload.reference_code is not None else extracted.get("reference_code"),
        due_date=due_dt,
        is_private=payload.is_private,
        creator_id=current_user.id,
        assignee_id=assignee_users[0].id if assignee_users else None,
        assignees=assignee_users,
        source_email_id=draft.id,
    )
    db.add(task)
    await db.flush()

    draft.status = "approved"
    draft.created_task_id = task.id

    db.add(
        AuditLog(
            task_id=task.id,
            actor_id=current_user.id,
            action="approved_from_email",
            changes_json={"draft_id": draft.id, "sender": draft.sender, "subject": draft.subject},
        )
    )
    for u in assignee_users:
        if u.id != current_user.id:
            db.add(
                Notification(
                    user_id=u.id,
                    task_id=task.id,
                    message=f"{current_user.full_name} creó una tarea desde correo y te la asignó: {task.title}",
                )
            )

    await db.commit()
    await db.refresh(task)
    return serialize_task(task)


@router.post("/drafts/{draft_id}/discard")
async def discard_draft(
    draft_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(EmailDraft).where(EmailDraft.id == draft_id, EmailDraft.owner_id == current_user.id)
    )
    draft = res.scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=404, detail="Propuesta de correo no encontrada")
    draft.status = "discarded"
    await db.commit()
    return {"ok": True}
