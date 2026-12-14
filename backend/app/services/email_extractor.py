from __future__ import annotations

import io
import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from app.config import get_settings
from app.models import TASK_CATEGORIES
from app.services.email_connectors import parse_raw_rfc822


_SPANISH_MONTHS = {
    "enero": 1,
    "febrero": 2,
    "marzo": 3,
    "abril": 4,
    "mayo": 5,
    "junio": 6,
    "julio": 7,
    "agosto": 8,
    "septiembre": 9,
    "setiembre": 9,
    "octubre": 10,
    "noviembre": 11,
    "diciembre": 12,
}


def parse_eml_bytes(data: bytes) -> dict[str, Any]:
    return parse_raw_rfc822(data, fallback_uid="eml-upload")


def parse_msg_bytes(data: bytes) -> dict[str, Any]:
    try:
        import extract_msg

        msg = extract_msg.Message(io.BytesIO(data))
        subject = (msg.subject or "(Sin asunto)").strip()
        sender = (msg.sender or "").strip()
        body = (msg.body or "").strip()
        msg_id = str(getattr(msg, "messageId", "") or "").strip()
        received_at: datetime | None = None
        if msg.date:
            try:
                if isinstance(msg.date, datetime):
                    received_at = msg.date if msg.date.tzinfo else msg.date.replace(tzinfo=timezone.utc)
            except Exception:
                received_at = None
        msg.close()
        return {
            "external_message_id": msg_id[:250],
            "sender": sender[:250],
            "subject": subject[:390],
            "received_at": received_at,
            "raw_body": body[:20000],
        }
    except Exception as exc:
        raise ValueError(f"No se pudo leer el archivo .msg: {exc}") from exc


def _extract_reference_code(text: str) -> str | None:
    patterns = [
        r"\b(20\d{2}-\d{2}-\d{5,7})\b",  # Radicado típico SuperSociedades ej. 2026-01-123456
        r"(?:radicado|oficio|memorando|resoluci[oó]n|auto)\s*(?:n[°o.]*|#|:)?\s*([A-Z0-9\-\/]{4,30})",
    ]
    for pat in patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            return m.group(1).strip()
    return None


def _extract_due_date(text: str) -> str | None:
    now = datetime.now(timezone.utc)

    # DD/MM/YYYY or DD-MM-YYYY
    m_num = re.search(r"\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b", text)
    if m_num:
        d, mo, y = int(m_num.group(1)), int(m_num.group(2)), int(m_num.group(3))
        try:
            return datetime(y, mo, d, 17, 0, tzinfo=timezone.utc).isoformat()
        except ValueError:
            pass

    # "15 de enero de 2027"
    m_txt = re.search(
        r"\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+de\s+(20\d{2}))?\b",
        text,
        flags=re.IGNORECASE,
    )
    if m_txt:
        d = int(m_txt.group(1))
        mo = _SPANISH_MONTHS[m_txt.group(2).lower()]
        y = int(m_txt.group(3)) if m_txt.group(3) else now.year
        try:
            return datetime(y, mo, d, 17, 0, tzinfo=timezone.utc).isoformat()
        except ValueError:
            pass

    lower = text.lower()
    if "para hoy" in lower or "inmediato" in lower:
        return now.replace(hour=17, minute=0, second=0, microsecond=0).isoformat()
    if "para mañana" in lower:
        return (now + timedelta(days=1)).replace(hour=17, minute=0, second=0, microsecond=0).isoformat()
    return None


def _heuristic_analyze(subject: str, sender: str, body: str) -> dict[str, Any]:
    combined = f"{subject}\n{body}".strip()
    lower = combined.lower()

    # Detect non-actionable automated noise
    noise_signals = [
        "no-reply",
        "noreply",
        "newsletter",
        "boletín informativo",
        "boletin informativo",
        "unsubscribe",
        "darse de baja",
        "notificación automática",
        "feliz cumpleaños",
    ]
    action_signals = [
        "solicito",
        "solicitamos",
        "requiero",
        "requerimiento",
        "favor",
        "pendiente",
        "plazo",
        "vence",
        "vencimiento",
        "urgente",
        "visto bueno",
        "revisión",
        "revision",
        "aprobar",
        "aprobación",
        "firmar",
        "firma",
        "remito",
        "comité",
        "comite",
        "acta",
        "respuesta",
        "radicado",
        "oficio",
        "memorando",
        "contratación",
        "contrato",
        "acto administrativo",
        "reunión",
        "citación",
        "informe",
    ]

    matched_actions = [kw for kw in action_signals if kw in lower]
    is_noise = any(ns in f"{sender} {lower}" for ns in noise_signals) and not matched_actions

    if is_noise or (len(body.strip()) < 15 and not matched_actions):
        return {
            "is_actionable": False,
            "action_reason": "Correo informativo o automático sin solicitud administrativa concreta.",
            "title": subject[:200] or "Seguimiento de correo",
            "description": body[:600],
            "priority": "baja",
            "suggested_due_date": None,
            "category": "General",
            "reference_code": _extract_reference_code(combined),
            "confidence": 0.65,
            "engine": "local-rules",
        }

    # Priority detection
    if any(w in lower for w in ("urgente", "inmediato", "prioritario", "hoy mismo", "término perentorio")):
        priority = "urgente"
    elif any(w in lower for w in ("plazo", "vencimiento", "requerimiento", "visto bueno", "firma")):
        priority = "alta"
    elif matched_actions:
        priority = "media"
    else:
        priority = "baja"

    # Category detection
    category = "General"
    if any(w in lower for w in ("acto administrativo", "resolución", "resolucion", "decreto", "auto")):
        category = "Actos Administrativos"
    elif any(w in lower for w in ("comité", "comite", "acta", "sesión", "sesion")):
        category = "Comités"
    elif any(w in lower for w in ("requerimiento", "tutela", "derecho de petición", "peticion", "contraloría", "procuraduría")):
        category = "Requerimientos"
    elif any(w in lower for w in ("contrato", "contratación", "contratacion", "secop", "supervisor", "cdp")):
        category = "Contratación"
    elif any(w in lower for w in ("despacho", "secretario", "secretaría", "visto bueno", "firma")):
        category = "Despacho"

    clean_subject = re.sub(r"^(?:re|rv|fw|fwd)\s*:\s*", "", subject, flags=re.IGNORECASE).strip()
    ref_code = _extract_reference_code(combined)
    due_iso = _extract_due_date(combined)

    reason_parts = []
    if matched_actions:
        reason_parts.append(f"Detecta solicitud/acción ({', '.join(matched_actions[:3])})")
    if ref_code:
        reason_parts.append(f"con referencia {ref_code}")
    if due_iso:
        reason_parts.append("y fecha límite explícita")
    action_reason = " ".join(reason_parts) if reason_parts else "Correo directo que requiere revisión administrativa."

    snippet = re.sub(r"\s+", " ", body).strip()[:800]
    desc = f"Remitente: {sender}\n\n{snippet}" if sender else snippet

    return {
        "is_actionable": True,
        "action_reason": action_reason,
        "title": (clean_subject or "Gestión administrativa desde correo")[:220],
        "description": desc,
        "priority": priority,
        "suggested_due_date": due_iso,
        "category": category,
        "reference_code": ref_code,
        "confidence": 0.78 if matched_actions else 0.55,
        "engine": "local-rules",
    }


async def analyze_email_for_task(
    subject: str,
    sender: str,
    body: str,
    team_names: list[str] | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    if not settings.azure_openai_enabled:
        return _heuristic_analyze(subject, sender, body)

    endpoint = settings.azure_openai_endpoint.rstrip("/")
    url = (
        f"{endpoint}/openai/deployments/{settings.azure_openai_deployment}/chat/completions"
        f"?api-version={settings.azure_openai_api_version}"
    )
    categories_str = ", ".join(TASK_CATEGORIES)
    team_str = ", ".join(team_names or [])

    system_prompt = (
        "Eres el asistente administrativo de la Secretaría General de SuperSociedades. "
        "Analiza un correo electrónico recibido y determina si genera una tarea administrativa para el CRM. "
        "Responde EXCLUSIVAMENTE en JSON válido con las llaves: "
        "is_actionable (boolean), action_reason (string corto en español explicando por qué incluirlo o descartarlo), "
        "title (string corto y claro de la tarea), description (resumen accionable en español), "
        "priority ('baja'|'media'|'alta'|'urgente'), suggested_due_date (ISO 8601 YYYY-MM-DD o null), "
        f"category (una de: {categories_str}), reference_code (radicado/oficio o null), "
        "confidence (número entre 0 y 1)."
    )
    user_prompt = (
        f"Equipo CRM: {team_str}\n"
        f"Remitente: {sender}\n"
        f"Asunto: {subject}\n"
        f"Cuerpo:\n{body[:6000]}"
    )

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                url,
                headers={"api-key": settings.azure_openai_api_key, "Content-Type": "application/json"},
                json={
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.1,
                    "response_format": {"type": "json_object"},
                },
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            parsed["engine"] = "azure_openai"
            if parsed.get("category") not in TASK_CATEGORIES:
                parsed["category"] = "General"
            if parsed.get("priority") not in ("baja", "media", "alta", "urgente"):
                parsed["priority"] = "media"
            return parsed
    except Exception:
        return _heuristic_analyze(subject, sender, body)
