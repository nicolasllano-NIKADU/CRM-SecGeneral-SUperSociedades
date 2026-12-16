import os
import sys
from email.message import EmailMessage
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

# Ensure backend/ is importable
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["CRM_ENV"] = "test"
os.environ["CRM_SECRET_KEY"] = "test-secret-key-for-crm-unit-tests-min-32chars"

from app import database  # noqa: E402
from app.main import app  # noqa: E402
from app.seed_users import seed_initial_users  # noqa: E402
from app.services.email_connectors import (  # noqa: E402
    decrypt_secret,
    encrypt_secret,
    fetch_imap_readonly,
)


@pytest_asyncio.fixture()
async def client(tmp_path):
    db_file = tmp_path / "test_crm.db"
    test_engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    TestSessionLocal = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)

    async def override_get_db():
        async with TestSessionLocal() as session:
            yield session

    from app import models  # noqa: F401

    async with test_engine.begin() as conn:
        await conn.run_sync(database.Base.metadata.create_all)

    async with TestSessionLocal() as session:
        await seed_initial_users(session)

    app.dependency_overrides[database.get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
    app.dependency_overrides.clear()
    await test_engine.dispose()


async def _login(client: AsyncClient, username: str, password: str) -> str:
    resp = await client.post("/api/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


@pytest.mark.asyncio
async def test_auth_and_rbac(client: AsyncClient):
    unauth = await client.get("/api/tasks")
    assert unauth.status_code == 401

    token_sup = await _login(client, "secgeneral", "SecGen2026!")
    token_col = await _login(client, "colaborador", "Colab2026!")

    me_sup = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token_sup}"})
    assert me_sup.status_code == 200
    assert me_sup.json()["role"] == "supervisor"

    adm_ok = await client.get("/api/admin/users", headers={"Authorization": f"Bearer {token_sup}"})
    assert adm_ok.status_code == 200
    assert len(adm_ok.json()) == 3

    adm_forbidden = await client.get("/api/admin/users", headers={"Authorization": f"Bearer {token_col}"})
    assert adm_forbidden.status_code == 403


@pytest.mark.asyncio
async def test_private_task_isolation_and_lifecycle(client: AsyncClient):
    token_sec = await _login(client, "secgeneral", "SecGen2026!")
    token_col = await _login(client, "colaborador", "Colab2026!")

    # Public task visible to all
    pub_resp = await client.post(
        "/api/tasks",
        headers={"Authorization": f"Bearer {token_sec}"},
        json={
            "title": "Revisar acto administrativo 2026-01-009812",
            "description": "Revisión jurídica previa a firma",
            "priority": "alta",
            "category": "Actos Administrativos",
            "reference_code": "2026-01-009812",
            "is_private": False,
        },
    )
    assert pub_resp.status_code == 201
    pub_id = pub_resp.json()["id"]

    # Private task created by secgeneral
    priv_resp = await client.post(
        "/api/tasks",
        headers={"Authorization": f"Bearer {token_sec}"},
        json={
            "title": "Nota reservada de despacho",
            "priority": "urgente",
            "is_private": True,
        },
    )
    assert priv_resp.status_code == 201
    priv_id = priv_resp.json()["id"]

    # Collaborator sees public task, NOT private task
    list_col = await client.get("/api/tasks", headers={"Authorization": f"Bearer {token_col}"})
    assert list_col.status_code == 200
    ids_col = [t["id"] for t in list_col.json()]
    assert pub_id in ids_col
    assert priv_id not in ids_col

    priv_get_col = await client.get(f"/api/tasks/{priv_id}", headers={"Authorization": f"Bearer {token_col}"})
    assert priv_get_col.status_code == 404

    # Lifecycle updates + subtask + comment + audit log
    upd = await client.patch(
        f"/api/tasks/{pub_id}",
        headers={"Authorization": f"Bearer {token_sec}"},
        json={"status": "en_curso"},
    )
    assert upd.status_code == 200
    assert upd.json()["status"] == "en_curso"

    sub = await client.post(
        f"/api/tasks/{pub_id}/subtasks",
        headers={"Authorization": f"Bearer {token_sec}"},
        json={"title": "Validar firma digital"},
    )
    assert sub.status_code == 201

    cmt = await client.post(
        f"/api/tasks/{pub_id}/comments",
        headers={"Authorization": f"Bearer {token_col}"},
        json={"content": "En revisión de anexos"},
    )
    assert cmt.status_code == 201

    done = await client.patch(
        f"/api/tasks/{pub_id}",
        headers={"Authorization": f"Bearer {token_sec}"},
        json={"status": "cumplida"},
    )
    assert done.status_code == 200
    assert done.json()["completed_at"] is not None

    audit = await client.get(f"/api/tasks/{pub_id}/audit", headers={"Authorization": f"Bearer {token_sec}"})
    assert audit.status_code == 200
    actions = [a["action"] for a in audit.json()]
    assert "created" in actions
    assert "status_changed" in actions
    assert "subtask_added" in actions
    assert "commented" in actions

    # Export CSV
    csv_resp = await client.get("/api/tasks/export", headers={"Authorization": f"Bearer {token_col}"})
    assert csv_resp.status_code == 200
    assert "2026-01-009812" in csv_resp.text
    assert "Nota reservada" not in csv_resp.text

    # Multi-assignee task + private visibility for multiple assignees
    users_list = (await client.get("/api/auth/users", headers={"Authorization": f"Bearer {token_sec}"})).json()
    all_ids = [u["id"] for u in users_list]
    multi_resp = await client.post(
        "/api/tasks",
        headers={"Authorization": f"Bearer {token_sec}"},
        json={
            "title": "Comité conjunto de Secretaría",
            "assignee_ids": all_ids,
            "is_private": True,
        },
    )
    assert multi_resp.status_code == 201
    assert set(multi_resp.json()["assignee_ids"]) == set(all_ids)
    # Collaborator is one of the assignees, so they CAN see this private multi-assignee task
    col_multi = await client.get(
        f"/api/tasks/{multi_resp.json()['id']}",
        headers={"Authorization": f"Bearer {token_col}"},
    )
    assert col_multi.status_code == 200


def test_fernet_encryption_roundtrip():
    secret = "SuperSociedadesAppPass!2026"
    token = encrypt_secret(secret)
    assert token != secret
    assert decrypt_secret(token) == secret


def test_imap_readonly_never_marks_seen():
    sample_msg = EmailMessage()
    sample_msg["From"] = "juridica@supersociedades.gov.co"
    sample_msg["Subject"] = "Urgente: Respuesta requerimiento radicado 2026-01-554321"
    sample_msg["Message-ID"] = "<msg-554321@supersociedades.gov.co>"
    sample_msg.set_content("Solicito proyectar respuesta antes del 20/12/2026.")
    raw_bytes = sample_msg.as_bytes()

    mock_conn = MagicMock()
    mock_conn.select.return_value = ("OK", [b"1"])
    mock_conn.uid.side_effect = [
        ("OK", [b"101"]),
        ("OK", [(b"101 (BODY[] {123})", raw_bytes)]),
    ]

    with patch("app.services.email_connectors.imaplib.IMAP4_SSL", return_value=mock_conn):
        mails = fetch_imap_readonly("outlook.office365.com", 993, "user@supersociedades.gov.co", "secret", "INBOX", 10)

    assert len(mails) == 1
    assert mails[0]["external_message_id"] == "<msg-554321@supersociedades.gov.co>"
    mock_conn.select.assert_called_once_with("INBOX", readonly=True)
    # Verify BODY.PEEK[] was used instead of RFC822 or BODY[]
    fetch_call = mock_conn.uid.call_args_list[1]
    assert fetch_call.args[0] == "fetch"
    assert fetch_call.args[2] == "(BODY.PEEK[])"


@pytest.mark.asyncio
async def test_per_user_email_isolation_sync_and_approve(client: AsyncClient):
    token_u1 = await _login(client, "admincrm", "Admin2026!")
    token_u2 = await _login(client, "colaborador", "Colab2026!")

    # U1 configures private IMAP mailbox
    cfg_resp = await client.put(
        "/api/emails/config",
        headers={"Authorization": f"Bearer {token_u1}"},
        json={
            "provider": "imap",
            "email_address": "coordinacion@supersociedades.gov.co",
            "imap_host": "outlook.office365.com",
            "imap_port": 993,
            "secret": "MiClaveSecreta123",
            "folder": "INBOX",
            "auto_sync_minutes": 15,
            "is_enabled": True,
        },
    )
    assert cfg_resp.status_code == 200
    assert cfg_resp.json()["has_secret"] is True
    assert "MiClaveSecreta123" not in cfg_resp.text

    # U2 has no config
    cfg_u2 = await client.get("/api/emails/config", headers={"Authorization": f"Bearer {token_u2}"})
    assert cfg_u2.status_code == 200
    assert cfg_u2.json()["configured"] is False

    # Sync U1 with mocked read-only IMAP returning 1 actionable + 1 newsletter
    fake_mails = [
        {
            "external_message_id": "<act-1@supersociedades.gov.co>",
            "sender": "despacho@supersociedades.gov.co",
            "subject": "Urgente: Visto bueno contrato radicado 2026-01-778899",
            "received_at": None,
            "raw_body": "Favor revisar el contrato y dar visto bueno para el 22/12/2026.",
        },
        {
            "external_message_id": "<noise-1@news.example.com>",
            "sender": "no-reply@news.example.com",
            "subject": "Boletín informativo semanal",
            "received_at": None,
            "raw_body": "Notificación automática de noticias. Para darse de baja haga clic aquí.",
        },
    ]

    with patch("app.routers.emails.fetch_imap_readonly", return_value=fake_mails):
        sync1 = await client.post("/api/emails/sync", headers={"Authorization": f"Bearer {token_u1}"})
        assert sync1.status_code == 200
        assert sync1.json()["scanned"] == 2
        assert sync1.json()["new_proposals"] == 1
        assert sync1.json()["non_actionable"] == 1

        # Re-sync deduplicates
        sync2 = await client.post("/api/emails/sync", headers={"Authorization": f"Bearer {token_u1}"})
        assert sync2.status_code == 200
        assert sync2.json()["skipped_duplicates"] == 2
        assert sync2.json()["new_proposals"] == 0

    # U1 sees 1 pending proposal; U2 sees 0
    drafts_u1 = await client.get("/api/emails/drafts", headers={"Authorization": f"Bearer {token_u1}"})
    assert drafts_u1.status_code == 200
    assert len(drafts_u1.json()) == 1
    draft_id = drafts_u1.json()[0]["id"]
    assert drafts_u1.json()[0]["extracted_json"]["reference_code"] == "2026-01-778899"

    drafts_u2 = await client.get("/api/emails/drafts", headers={"Authorization": f"Bearer {token_u2}"})
    assert drafts_u2.status_code == 200
    assert len(drafts_u2.json()) == 0

    # U2 cannot approve U1's draft
    forbid_app = await client.post(
        f"/api/emails/drafts/{draft_id}/approve",
        headers={"Authorization": f"Bearer {token_u2}"},
        json={},
    )
    assert forbid_app.status_code == 404

    # U1 approves draft into CRM task
    app_resp = await client.post(
        f"/api/emails/drafts/{draft_id}/approve",
        headers={"Authorization": f"Bearer {token_u1}"},
        json={"is_private": False},
    )
    assert app_resp.status_code == 201
    created_task_id = app_resp.json()["id"]
    assert app_resp.json()["source_email_id"] == draft_id

    audit = await client.get(f"/api/tasks/{created_task_id}/audit", headers={"Authorization": f"Bearer {token_u1}"})
    assert audit.status_code == 200
    assert audit.json()[0]["action"] == "approved_from_email"

    # Also verify .eml manual upload
    eml = EmailMessage()
    eml["From"] = "control@supersociedades.gov.co"
    eml["Subject"] = "Requerimiento de comité de contratación"
    eml["Message-ID"] = "<eml-999@supersociedades.gov.co>"
    eml.set_content("Solicito preparar acta del comité para el 30/12/2026.")
    eml_resp = await client.post(
        "/api/emails/ingest-file",
        headers={"Authorization": f"Bearer {token_u2}"},
        files={"file": ("requerimiento.eml", eml.as_bytes(), "message/rfc822")},
    )
    assert eml_resp.status_code == 201


@pytest.mark.asyncio
async def test_excel_import_and_export(client: AsyncClient):
    excel_path = BACKEND_DIR.parent / "00. Tablero Seguimiento Tareas Secretaría General.xlsx"
    if not excel_path.exists():
        pytest.skip("Archivo Excel de prueba no presente")

    token_sec = await _login(client, "secgeneral", "SecGen2026!")
    xlsx_bytes = excel_path.read_bytes()

    imp1 = await client.post(
        "/api/tasks/import-excel",
        headers={"Authorization": f"Bearer {token_sec}"},
        files={
            "file": (
                excel_path.name,
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert imp1.status_code == 200, imp1.text
    assert imp1.json()["imported"] == 217
    assert imp1.json()["catalogs_loaded"] > 50

    # Re-importing updates idempotently without duplicating rows
    imp2 = await client.post(
        "/api/tasks/import-excel",
        headers={"Authorization": f"Bearer {token_sec}"},
        files={
            "file": (
                excel_path.name,
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert imp2.status_code == 200
    assert imp2.json()["imported"] == 0
    assert imp2.json()["updated"] == 217

    cats = await client.get("/api/tasks/catalogs", headers={"Authorization": f"Bearer {token_sec}"})
    assert cats.status_code == 200
    assert "Secretaría General" in cats.json()["dependencies"]
    assert len(cats.json()["responsibles"]) >= 50

    exp = await client.get("/api/tasks/export-excel", headers={"Authorization": f"Bearer {token_sec}"})
    assert exp.status_code == 200
    assert len(exp.content) > 5000
