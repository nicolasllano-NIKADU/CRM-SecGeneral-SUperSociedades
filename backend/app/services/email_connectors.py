from __future__ import annotations

import email
from email import policy
from email.utils import parsedate_to_datetime
import imaplib
import re
from datetime import datetime, timezone
from typing import Any

import httpx
from cryptography.fernet import Fernet

from app.config import get_settings


def _get_fernet() -> Fernet:
    settings = get_settings()
    key = settings.effective_encryption_key
    return Fernet(key.encode("utf-8"))


def encrypt_secret(plain_secret: str) -> str:
    return _get_fernet().encrypt(plain_secret.encode("utf-8")).decode("utf-8")


def decrypt_secret(encrypted_secret: str) -> str:
    return _get_fernet().decrypt(encrypted_secret.encode("utf-8")).decode("utf-8")


def _strip_html(html: str) -> str:
    text = re.sub(r"<style[^>]*>.*?</style>", " ", html, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<script[^>]*>.*?</script>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def extract_body_from_email_message(msg: email.message.EmailMessage) -> str:
    plain_parts: list[str] = []
    html_parts: list[str] = []

    if msg.is_multipart():
        for part in msg.walk():
            content_disposition = str(part.get_content_disposition() or "")
            if "attachment" in content_disposition:
                continue
            ctype = part.get_content_type()
            try:
                content = part.get_content()
            except Exception:
                payload = part.get_payload(decode=True)
                content = payload.decode("utf-8", errors="replace") if isinstance(payload, bytes) else str(payload or "")
            if ctype == "text/plain" and isinstance(content, str):
                plain_parts.append(content)
            elif ctype == "text/html" and isinstance(content, str):
                html_parts.append(content)
    else:
        try:
            content = msg.get_content()
        except Exception:
            payload = msg.get_payload(decode=True)
            content = payload.decode("utf-8", errors="replace") if isinstance(payload, bytes) else str(payload or "")
        if msg.get_content_type() == "text/html" and isinstance(content, str):
            html_parts.append(content)
        elif isinstance(content, str):
            plain_parts.append(content)

    if plain_parts:
        return "\n".join(p.strip() for p in plain_parts if p.strip()).strip()
    if html_parts:
        return _strip_html("\n".join(html_parts))
    return ""


def parse_raw_rfc822(raw_bytes: bytes, fallback_uid: str = "") -> dict[str, Any]:
    msg = email.message_from_bytes(raw_bytes, policy=policy.default)
    subject = str(msg.get("Subject") or "(Sin asunto)").strip()
    sender = str(msg.get("From") or "").strip()
    msg_id = str(msg.get("Message-ID") or "").strip() or f"imap-uid-{fallback_uid}"
    date_hdr = msg.get("Date")
    received_at: datetime | None = None
    if date_hdr:
        try:
            received_at = parsedate_to_datetime(str(date_hdr))
            if received_at.tzinfo is None:
                received_at = received_at.replace(tzinfo=timezone.utc)
        except Exception:
            received_at = None
    body = extract_body_from_email_message(msg)
    return {
        "external_message_id": msg_id[:250],
        "sender": sender[:250],
        "subject": subject[:390],
        "received_at": received_at,
        "raw_body": body[:20000],
    }


def fetch_imap_readonly(
    host: str,
    port: int,
    email_address: str,
    password: str,
    folder: str = "INBOX",
    limit: int = 20,
) -> list[dict[str, Any]]:
    """
    Connects via IMAP4_SSL in STRICT read-only mode:
    - Uses conn.select(folder, readonly=True) -> IMAP EXAMINE
    - Uses UID FETCH <uid> (BODY.PEEK[]) -> NEVER sets the \\Seen flag.
    """
    conn = imaplib.IMAP4_SSL(host, port)
    results: list[dict[str, Any]] = []
    try:
        conn.login(email_address, password)
        status_sel, _ = conn.select(folder, readonly=True)
        if status_sel != "OK":
            raise RuntimeError(f"No fue posible abrir la carpeta '{folder}' en modo solo lectura")

        status_search, data = conn.uid("search", None, "ALL")
        if status_search != "OK" or not data or not data[0]:
            return []

        uids = data[0].split()
        target_uids = uids[-limit:] if limit > 0 else uids

        for uid_bytes in reversed(target_uids):
            uid_str = uid_bytes.decode("utf-8", errors="ignore")
            status_fetch, msg_data = conn.uid("fetch", uid_bytes, "(BODY.PEEK[])")
            if status_fetch != "OK" or not msg_data:
                continue
            raw_bytes: bytes | None = None
            for item in msg_data:
                if isinstance(item, tuple) and len(item) >= 2 and isinstance(item[1], (bytes, bytearray)):
                    raw_bytes = bytes(item[1])
                    break
            if raw_bytes:
                results.append(parse_raw_rfc822(raw_bytes, fallback_uid=uid_str))
        return results
    finally:
        try:
            conn.close()
        except Exception:
            pass
        try:
            conn.logout()
        except Exception:
            pass


def test_imap_connection(
    host: str,
    port: int,
    email_address: str,
    password: str,
    folder: str = "INBOX",
) -> str:
    conn = imaplib.IMAP4_SSL(host, port)
    try:
        conn.login(email_address, password)
        status_sel, _ = conn.select(folder, readonly=True)
        if status_sel != "OK":
            raise RuntimeError(f"No se pudo acceder a la carpeta {folder} en modo solo lectura")
        conn.noop()
        return f"Conexión IMAP solo lectura exitosa ({email_address} / {folder})"
    finally:
        try:
            conn.close()
        except Exception:
            pass
        try:
            conn.logout()
        except Exception:
            pass


async def acquire_graph_app_token(tenant_id: str, client_id: str, client_secret: str) -> str:
    """Acquires an App-Only OAuth 2.0 access token via Client Credentials flow."""
    url = f"https://login.microsoftonline.com/{tenant_id.strip()}/oauth2/v2.0/token"
    form_data = {
        "client_id": client_id.strip(),
        "client_secret": client_secret.strip(),
        "grant_type": "client_credentials",
        "scope": "https://graph.microsoft.com/.default",
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(url, data=form_data)
        if resp.status_code >= 400:
            raise RuntimeError(f"Error obteniendo token Entra ID ({resp.status_code}): {resp.text[:250]}")
        token = resp.json().get("access_token")
        if not token:
            raise RuntimeError("Microsoft Entra ID no devolvió access_token")
        return token


async def fetch_graph_readonly(
    access_token: str,
    limit: int = 20,
    user_email: str | None = None,
) -> list[dict[str, Any]]:
    """
    Reads Microsoft 365 messages via Graph API GET (Mail.Read).
    Strictly read-only; never modifies isRead.
    """
    base_path = f"users/{user_email.strip()}" if user_email else "me"
    url = (
        f"https://graph.microsoft.com/v1.0/{base_path}/mailFolders/inbox/messages"
        f"?$top={limit}&$orderby=receivedDateTime desc"
        f"&$select=id,internetMessageId,subject,from,receivedDateTime,bodyPreview,body"
    )
    headers = {"Authorization": f"Bearer {access_token}"}
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(url, headers=headers)
        if resp.status_code >= 400:
            raise RuntimeError(f"Microsoft Graph error {resp.status_code}: {resp.text[:250]}")
        payload = resp.json()

    items: list[dict[str, Any]] = []
    for msg in payload.get("value", []):
        sender_info = (msg.get("from") or {}).get("emailAddress") or {}
        sender = f"{sender_info.get('name', '')} <{sender_info.get('address', '')}>".strip()
        body_obj = msg.get("body") or {}
        raw_content = body_obj.get("content") or msg.get("bodyPreview") or ""
        if body_obj.get("contentType", "").lower() == "html":
            raw_content = _strip_html(raw_content)
        received_at = None
        if msg.get("receivedDateTime"):
            try:
                received_at = datetime.fromisoformat(msg["receivedDateTime"].replace("Z", "+00:00"))
            except Exception:
                received_at = None
        items.append(
            {
                "external_message_id": (msg.get("internetMessageId") or msg.get("id") or "")[:250],
                "sender": sender[:250],
                "subject": (msg.get("subject") or "(Sin asunto)")[:390],
                "received_at": received_at,
                "raw_body": raw_content[:20000],
            }
        )
    return items


async def test_graph_connection(access_token: str, user_email: str | None = None) -> str:
    headers = {"Authorization": f"Bearer {access_token}"}
    base_path = f"users/{user_email.strip()}" if user_email else "me"
    url = f"https://graph.microsoft.com/v1.0/{base_path}/mailFolders/inbox/messages?$top=1&$select=id,subject"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(url, headers=headers)
        if resp.status_code >= 400:
            raise RuntimeError(f"Microsoft Graph error {resp.status_code}: {resp.text[:250]}")
        target = user_email or "usuario autenticado"
        return f"Conexión Microsoft 365 (Mail.Read solo lectura) exitosa para {target}"
