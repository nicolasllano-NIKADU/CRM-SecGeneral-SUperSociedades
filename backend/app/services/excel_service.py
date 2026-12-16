from __future__ import annotations

import io
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog, CatalogItem, Task, User


STATUS_FROM_EXCEL = {
    "pendiente": "pendiente",
    "en curso": "en_curso",
    "en_curso": "en_curso",
    "en progreso": "en_curso",
    "suspendida": "suspendida",
    "bloqueada": "suspendida",
    "cumplida": "cumplida",
    "completada": "cumplida",
}

STATUS_TO_EXCEL = {
    "pendiente": "Pendiente",
    "en_curso": "En curso",
    "suspendida": "Suspendida",
    "cumplida": "Cumplida",
}

PRIORITY_FROM_EXCEL = {
    "alta": "alta",
    "media": "media",
    "baja": "baja",
    "urgente": "urgente",
}

PRIORITY_TO_EXCEL = {
    "alta": "Alta",
    "media": "Media",
    "baja": "Baja",
    "urgente": "Urgente",
}


def _norm(s: str) -> str:
    txt = unicodedata.normalize("NFKD", (s or "").strip().lower())
    return "".join(c for c in txt if not unicodedata.combining(c))


def compute_task_alert(status: str, due_date: datetime | None) -> str:
    if status == "cumplida":
        return "Cumplida"
    if not due_date:
        return "Sin fecha"
    now = datetime.now(timezone.utc)
    due = due_date if due_date.tzinfo else due_date.replace(tzinfo=timezone.utc)
    if due < now:
        return "Vencida"
    if due <= now + timedelta(days=7):
        return "Vence en 7 días"
    return "Al día"


def _parse_excel_date(val: Any) -> datetime | None:
    if val is None or val == "":
        return None
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    if isinstance(val, (int, float)):
        # Excel serial date fallback
        base = datetime(1899, 12, 30, tzinfo=timezone.utc)
        try:
            return base + timedelta(days=float(val))
        except Exception:
            return None
    s = str(val).strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%Y-%m-%d %H:%M:%S", "%d-%m-%Y"):
        try:
            return datetime.strptime(s[:19], fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def _clean_str(val: Any) -> str:
    if val is None:
        return ""
    return str(val).strip()


def _parse_int(val: Any) -> int | None:
    if val is None or val == "":
        return None
    try:
        return int(float(val))
    except Exception:
        return None


async def import_excel_workbook(
    file_bytes: bytes,
    actor: User,
    db: AsyncSession,
) -> dict[str, Any]:
    wb = load_workbook(io.BytesIO(file_bytes), data_only=True)

    # 1. Load catalogs from 'Listas' sheet if present
    catalog_pairs: set[tuple[str, str]] = set()
    if "Listas" in wb.sheetnames:
        ws_lists = wb["Listas"]
        col_kind_map = {
            2: "responsible_origin",
            3: "dependency",
            4: "responsible",
            5: "area",
            6: "activity_origin",
        }
        for row in ws_lists.iter_rows(min_row=2, values_only=True):
            for idx, kind in col_kind_map.items():
                if idx < len(row):
                    val = _clean_str(row[idx])
                    if val:
                        catalog_pairs.add((kind, val))

    # Map active internal CRM users by normalized full_name for auto-linking seguimiento interno
    users_res = await db.execute(select(User).where(User.is_active.is_(True)))
    crm_users = list(users_res.scalars().all())
    user_by_norm_name = {_norm(u.full_name): u for u in crm_users}

    # 2. Import rows from 'Actividades' sheet (or active sheet fallback)
    sheet_name = "Actividades" if "Actividades" in wb.sheetnames else wb.sheetnames[0]
    ws = wb[sheet_name]

    headers = [_norm(_clean_str(c)) for c in next(ws.iter_rows(min_row=1, max_row=1, values_only=True))]
    col_idx = {h: i for i, h in enumerate(headers) if h}

    def get_col(row: tuple, *candidates: str) -> Any:
        for cand in candidates:
            idx = col_idx.get(_norm(cand))
            if idx is not None and idx < len(row):
                return row[idx]
        return None

    # Preload existing tasks indexed by item_number for idempotent upsert
    existing_res = await db.execute(select(Task).where(Task.item_number.is_not(None)))
    existing_by_num = {t.item_number: t for t in existing_res.scalars().all() if t.item_number is not None}

    imported = 0
    updated = 0
    skipped = 0

    for row in ws.iter_rows(min_row=2, values_only=True):
        title = _clean_str(get_col(row, "Actividad", "Título", "Titulo"))
        if not title:
            skipped += 1
            continue

        item_num = _parse_int(get_col(row, "N.°", "N.", "No", "Numero", "ID"))
        responsible = _clean_str(get_col(row, "Responsable"))
        resp_origin = _clean_str(get_col(row, "Origen del responsable"))
        area = _clean_str(get_col(row, "Área", "Area"))
        dependency = _clean_str(get_col(row, "Dependencia"))
        assigned_dt = _parse_excel_date(get_col(row, "Fecha de asignación", "Fecha de asignacion"))
        due_dt = _parse_excel_date(get_col(row, "Fecha de cumplimiento", "Fecha límite", "Fecha limite"))
        raw_prio = _norm(_clean_str(get_col(row, "Prioridad")))
        priority = PRIORITY_FROM_EXCEL.get(raw_prio, "media")
        seguimiento = _clean_str(get_col(row, "Seguimiento", "Descripción", "Descripcion"))
        result = _clean_str(get_col(row, "Resultado"))
        raw_status = _norm(_clean_str(get_col(row, "Estado")))
        status = STATUS_FROM_EXCEL.get(raw_status, "pendiente")
        act_origin = _clean_str(get_col(row, "Origen de la actividad"))
        ref_code = _clean_str(get_col(row, "Código de origen", "Codigo de origen", "Radicado")) or None
        sort_order = _parse_int(get_col(row, "Orden"))

        # Collect catalog entries observed in data too
        if dependency:
            catalog_pairs.add(("dependency", dependency))
        if area:
            catalog_pairs.add(("area", area))
        if responsible:
            catalog_pairs.add(("responsible", responsible))
        if resp_origin:
            catalog_pairs.add(("responsible_origin", resp_origin))
        if act_origin:
            catalog_pairs.add(("activity_origin", act_origin))

        # Auto-assign internal seguimiento if responsible matches one of the 3 CRM users
        matched_user = user_by_norm_name.get(_norm(responsible))

        if item_num is not None and item_num in existing_by_num:
            task = existing_by_num[item_num]
            task.title = title[:500]
            task.responsible_name = responsible[:300]
            task.responsible_origin = resp_origin[:120]
            task.area = area[:200]
            task.dependency = dependency[:200]
            task.category = (dependency or "Secretaría General")[:120]
            task.assigned_date = assigned_dt
            task.due_date = due_dt
            task.priority = priority
            task.description = seguimiento
            task.result = result
            task.status = status
            task.activity_origin = act_origin[:160]
            task.reference_code = ref_code[:80] if ref_code else None
            task.sort_order = sort_order
            if status == "cumplida" and not task.completed_at:
                task.completed_at = datetime.now(timezone.utc)
            elif status != "cumplida":
                task.completed_at = None
            if matched_user and not task.assignees:
                task.assignees = [matched_user]
                task.assignee_id = matched_user.id
            updated += 1
        else:
            task = Task(
                item_number=item_num,
                title=title[:500],
                responsible_name=responsible[:300],
                responsible_origin=resp_origin[:120],
                area=area[:200],
                dependency=dependency[:200],
                category=(dependency or "Secretaría General")[:120],
                assigned_date=assigned_dt,
                due_date=due_dt,
                priority=priority,
                description=seguimiento,
                result=result,
                status=status,
                activity_origin=act_origin[:160],
                reference_code=ref_code[:80] if ref_code else None,
                sort_order=sort_order,
                is_private=False,
                creator_id=actor.id,
                assignee_id=matched_user.id if matched_user else None,
                assignees=[matched_user] if matched_user else [],
                completed_at=datetime.now(timezone.utc) if status == "cumplida" else None,
            )
            db.add(task)
            await db.flush()
            if item_num is not None:
                existing_by_num[item_num] = task
            db.add(
                AuditLog(
                    task_id=task.id,
                    actor_id=actor.id,
                    action="imported_from_excel",
                    changes_json={"item_number": item_num, "status": status},
                )
            )
            imported += 1

    # 3. Persist new catalog items idempotently
    existing_cats_res = await db.execute(select(CatalogItem.kind, CatalogItem.value))
    existing_cats = set(existing_cats_res.all())
    catalogs_added = 0
    for kind, val in sorted(catalog_pairs):
        if (kind, val) not in existing_cats:
            db.add(CatalogItem(kind=kind, value=val[:240]))
            catalogs_added += 1

    await db.commit()
    return {
        "imported": imported,
        "updated": updated,
        "skipped": skipped,
        "catalogs_loaded": len(existing_cats) + catalogs_added,
        "message": f"Importación completada: {imported} nuevas, {updated} actualizadas, {skipped} filas vacías omitidas.",
    }


def build_excel_export(tasks: list[Task]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Actividades"

    headers = [
        "N.°",
        "Actividad",
        "Responsable",
        "Origen del responsable",
        "Área",
        "Dependencia",
        "Fecha de asignación",
        "Fecha de cumplimiento",
        "Prioridad",
        "Seguimiento",
        "Resultado",
        "Estado",
        "Alerta",
        "Origen de la actividad",
        "Código de origen",
        "Orden",
        "Seguimiento interno (CRM)",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F2942", end_color="0F2942", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=10)
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

    for idx, t in enumerate(tasks, start=1):
        internal_names = ", ".join(u.full_name for u in (t.assignees or []))
        ws.append(
            [
                t.item_number if t.item_number is not None else idx,
                t.title,
                t.responsible_name or "",
                t.responsible_origin or "",
                t.area or "",
                t.dependency or t.category or "",
                t.assigned_date.strftime("%Y-%m-%d") if t.assigned_date else "",
                t.due_date.strftime("%Y-%m-%d") if t.due_date else "",
                PRIORITY_TO_EXCEL.get(t.priority, t.priority),
                t.description or "",
                t.result or "",
                STATUS_TO_EXCEL.get(t.status, t.status),
                compute_task_alert(t.status, t.due_date),
                t.activity_origin or "",
                t.reference_code or "",
                t.sort_order if t.sort_order is not None else "",
                internal_names,
            ]
        )

    ws.freeze_panes = "A2"
    col_widths = [8, 48, 28, 22, 30, 30, 16, 16, 12, 42, 32, 14, 16, 24, 16, 10, 28]
    for col_i, width in enumerate(col_widths, start=1):
        col_letter = ws.cell(row=1, column=col_i).column_letter
        ws.column_dimensions[col_letter].width = width

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
