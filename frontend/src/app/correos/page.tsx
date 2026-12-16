"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  EyeOff,
  FileUp,
  Inbox,
  MailCheck,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  apiFetch,
  EmailDraftOut,
  EmailSyncResponse,
  MailConfigOut,
  UserPublic,
} from "@/lib/api";
import { CATEGORIES, PRIORITIES } from "@/lib/constants";

type TabKey = "proposals" | "config" | "manual";

export default function CorreosPage() {
  const [tab, setTab] = useState<TabKey>("proposals");
  const [drafts, setDrafts] = useState<EmailDraftOut[]>([]);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [config, setConfig] = useState<MailConfigOut | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [bannerMsg, setBannerMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Per-draft inline approval adjustments
  const [edits, setEdits] = useState<
    Record<number, { assignee_id: string; is_private: boolean; priority: string; category: string }>
  >({});

  // Mail config form
  const [provider, setProvider] = useState<"imap" | "ms_graph">("ms_graph");
  const [emailAddress, setEmailAddress] = useState("");
  const [imapHost, setImapHost] = useState("outlook.office365.com");
  const [imapPort, setImapPort] = useState(993);
  const [secret, setSecret] = useState("");
  const [folder, setFolder] = useState("INBOX");
  const [autoSyncMinutes, setAutoSyncMinutes] = useState(15);
  const [testingConn, setTestingConn] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Manual ingest form
  const [manualSender, setManualSender] = useState("");
  const [manualSubject, setManualSubject] = useState("");
  const [manualBody, setManualBody] = useState("");
  const [ingesting, setIngesting] = useState(false);

  const loadAll = useCallback(async () => {
    const [dList, uList, cfg] = await Promise.all([
      apiFetch<EmailDraftOut[]>("/api/emails/drafts"),
      apiFetch<UserPublic[]>("/api/auth/users"),
      apiFetch<MailConfigOut>("/api/emails/config"),
    ]);
    setDrafts(dList);
    setUsers(uList);
    setConfig(cfg);
    if (cfg.configured) {
      setProvider((cfg.provider as "imap" | "ms_graph") || "imap");
      setEmailAddress(cfg.email_address || "");
      setImapHost(cfg.imap_host || "outlook.office365.com");
      setImapPort(cfg.imap_port || 993);
      setFolder(cfg.folder || "INBOX");
      setAutoSyncMinutes(cfg.auto_sync_minutes || 0);
    }
  }, []);

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, [loadAll]);

  const handleSync = async () => {
    setSyncing(true);
    setBannerMsg("");
    setErrorMsg("");
    try {
      const res = await apiFetch<EmailSyncResponse>("/api/emails/sync", { method: "POST" });
      setBannerMsg(res.message);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al sincronizar bandeja");
    } finally {
      setSyncing(false);
    }
  };

  const handleApprove = async (draft: EmailDraftOut) => {
    setErrorMsg("");
    const custom = edits[draft.id];
    await apiFetch(`/api/emails/drafts/${draft.id}/approve`, {
      method: "POST",
      body: JSON.stringify({
        priority: custom?.priority || draft.extracted_json?.priority || "media",
        category: custom?.category || draft.extracted_json?.category || "General",
        assignee_id: custom?.assignee_id ? Number(custom.assignee_id) : undefined,
        is_private: custom?.is_private || false,
      }),
    });
    setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
    setBannerMsg("Correo incluido como tarea en el CRM.");
  };

  const handleDiscard = async (draftId: number) => {
    await apiFetch(`/api/emails/drafts/${draftId}/discard`, { method: "POST" });
    setDrafts((prev) => prev.filter((d) => d.id !== draftId));
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setBannerMsg("");
    setErrorMsg("");
    try {
      await apiFetch<MailConfigOut>("/api/emails/config", {
        method: "PUT",
        body: JSON.stringify({
          provider,
          email_address: emailAddress,
          imap_host: provider === "imap" ? imapHost : null,
          imap_port: imapPort,
          secret: secret || null,
          folder,
          auto_sync_minutes: autoSyncMinutes,
          is_enabled: true,
        }),
      });
      setSecret("");
      setBannerMsg("Configuración de correo guardada de forma cifrada y privada.");
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "No se pudo guardar la configuración");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setBannerMsg("");
    setErrorMsg("");
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>("/api/emails/config/test", {
        method: "POST",
        body: JSON.stringify({
          provider,
          email_address: emailAddress,
          imap_host: provider === "imap" ? imapHost : null,
          imap_port: imapPort,
          secret: secret || null,
          folder,
        }),
      });
      setBannerMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Falló la prueba de conexión");
    } finally {
      setTestingConn(false);
    }
  };

  const handleManualText = async (e: React.FormEvent) => {
    e.preventDefault();
    setIngesting(true);
    setErrorMsg("");
    try {
      await apiFetch<EmailDraftOut>("/api/emails/ingest", {
        method: "POST",
        body: JSON.stringify({
          sender: manualSender,
          subject: manualSubject,
          body: manualBody,
        }),
      });
      setManualSender("");
      setManualSubject("");
      setManualBody("");
      setBannerMsg("Correo analizado por el agente y agregado a tus propuestas.");
      setTab("proposals");
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al analizar el correo");
    } finally {
      setIngesting(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIngesting(true);
    setErrorMsg("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      await apiFetch<EmailDraftOut>("/api/emails/ingest-file", {
        method: "POST",
        body: fd,
      });
      setBannerMsg(`Archivo ${file.name} analizado y agregado a tus propuestas.`);
      setTab("proposals");
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "No se pudo procesar el archivo");
    } finally {
      setIngesting(false);
      e.target.value = "";
    }
  };

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-navy-900 md:text-2xl">
            Agente de Correo Institucional
          </h2>
          <p className="text-xs text-slate-500 md:text-sm">
            Lectura privada por usuario sin marcar correos como leídos en tu bandeja
          </p>
        </div>

        <button
          onClick={handleSync}
          disabled={syncing || !config?.configured}
          className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-navy-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Escaneando bandeja..." : "Sincronizar bandeja (sin marcar leídos)"}
        </button>
      </div>

      {/* Read-only privacy guarantee pill */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900">
        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
        <span>
          <strong>Privacidad y Solo Lectura:</strong> tu configuración y tus propuestas son visibles{" "}
          <strong>únicamente para ti</strong>. El agente lee vía{" "}
          <code className="rounded bg-white/80 px-1">IMAP EXAMINE + BODY.PEEK[]</code> o{" "}
          <code className="rounded bg-white/80 px-1">Graph Mail.Read</code>, por lo que{" "}
          <strong>jamás marca correos como leídos</strong> en Outlook.
        </span>
      </div>

      {bannerMsg && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800">
          {bannerMsg}
        </div>
      )}
      {errorMsg && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Tabs */}
      <div className="mb-4 flex gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab("proposals")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            tab === "proposals" ? "bg-navy-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" /> Propuestas ({drafts.length})
        </button>
        <button
          onClick={() => setTab("config")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            tab === "config" ? "bg-navy-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Settings className="h-3.5 w-3.5" /> Configurar Mi Correo
        </button>
        <button
          onClick={() => setTab("manual")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            tab === "manual" ? "bg-navy-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileUp className="h-3.5 w-3.5" /> Carga Manual (.eml / .msg)
        </button>
      </div>

      {/* Tab 1: Proposals */}
      {tab === "proposals" && (
        <div className="space-y-3">
          {drafts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <Inbox className="mx-auto mb-2 h-8 w-8 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No tienes propuestas de correo pendientes
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {config?.configured
                  ? "Pulsa 'Sincronizar bandeja' para que el agente analice tus correos recientes."
                  : "Configura tu correo institucional en 'Configurar Mi Correo' o usa 'Carga Manual'."}
              </p>
            </div>
          ) : (
            drafts.map((d) => {
              const ex = d.extracted_json || {};
              const cur = edits[d.id] || {
                assignee_id: "",
                is_private: false,
                priority: ex.priority || "media",
                category: ex.category || "General",
              };
              const updateEdit = (patch: Partial<typeof cur>) =>
                setEdits((prev) => ({ ...prev, [d.id]: { ...cur, ...patch } }));

              return (
                <div
                  key={d.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="font-semibold text-navy-800">{d.sender || "Remitente"}</span>
                        {ex.reference_code && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                            {ex.reference_code}
                          </span>
                        )}
                        <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                          {d.action_reason}
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-bold text-slate-900">
                        {ex.title || d.subject}
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 line-clamp-3">
                        {ex.description || d.raw_body}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs sm:grid-cols-4">
                    <select
                      value={cur.priority}
                      onChange={(e) => updateEdit({ priority: e.target.value })}
                      className="rounded-lg border border-slate-200 px-2 py-1.5"
                    >
                      {PRIORITIES.map((p) => (
                        <option key={p.key} value={p.key}>
                          Prioridad: {p.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={cur.category}
                      onChange={(e) => updateEdit({ category: e.target.value })}
                      className="rounded-lg border border-slate-200 px-2 py-1.5"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={cur.assignee_id}
                      onChange={(e) => updateEdit({ assignee_id: e.target.value })}
                      className="rounded-lg border border-slate-200 px-2 py-1.5"
                    >
                      <option value="">Asignarme a mí</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name}
                        </option>
                      ))}
                    </select>
                    <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5">
                      <input
                        type="checkbox"
                        checked={cur.is_private}
                        onChange={(e) => updateEdit({ is_private: e.target.checked })}
                      />
                      <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                      <span>Privada</span>
                    </label>
                  </div>

                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button
                      onClick={() => handleDiscard(d.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Descartar
                    </button>
                    <button
                      onClick={() => handleApprove(d)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" /> Incluir en el CRM
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Per-user Email Config */}
      {tab === "config" && (
        <form
          onSubmit={handleSaveConfig}
          className="max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">Mi Conexión de Correo Institucional</h3>
              <p className="text-slate-500">
                Tus credenciales se cifran con Fernet y son privadas para tu usuario.
              </p>
            </div>
            {config?.configured && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                <MailCheck className="h-3.5 w-3.5" /> Configurado
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Protocolo</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as "imap" | "ms_graph")}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                <option value="ms_graph">
                  Microsoft 365 Corporativo (Graph API — Automático)
                </option>
                <option value="imap">IMAP Seguro (Otros servidores)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Correo institucional</label>
              <input
                type="email"
                required
                value={emailAddress}
                onChange={(e) => setEmailAddress(e.target.value)}
                placeholder="usuario@supersociedades.gov.co"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          {provider === "imap" && (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">Servidor IMAP</label>
                <input
                  required
                  value={imapHost}
                  onChange={(e) => setImapHost(e.target.value)}
                  placeholder="outlook.office365.com"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Puerto SSL</label>
                <input
                  type="number"
                  required
                  value={imapPort}
                  onChange={(e) => setImapPort(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
            </div>
          )}

          {provider === "ms_graph" && config?.graph_app_configured ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-900">
              <strong>Credenciales corporativas de Microsoft 365 activas en el servidor.</strong>{" "}
              Solo ingresa tu correo institucional autorizado (ej.{" "}
              <code className="rounded bg-white/80 px-1">NLlano@supersociedades.gov.co</code>) y
              haz clic en <strong>Probar conexión</strong> y <strong>Guardar Configuración</strong>;
              el token OAuth 2.0 se renueva automáticamente.
            </div>
          ) : (
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                {provider === "imap"
                  ? "Contraseña o App Password"
                  : "Token de acceso Microsoft Graph (Mail.Read)"}
              </label>
              <input
                type="password"
                required={!config?.configured}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={
                  config?.has_secret
                    ? "•••••••• (dejar vacío para conservar el secreto guardado)"
                    : "Ingresa tu contraseña de aplicación o token"
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Carpeta</label>
              <input
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Frecuencia sugerida</label>
              <select
                value={autoSyncMinutes}
                onChange={(e) => setAutoSyncMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                <option value={0}>Solo manual</option>
                <option value={15}>Cada 15 minutos</option>
                <option value={30}>Cada 30 minutos</option>
                <option value={60}>Cada hora</option>
              </select>
            </div>
          </div>

          {config?.last_sync_at && (
            <p className="text-[11px] text-slate-500">
              Última sincronización: {new Date(config.last_sync_at).toLocaleString("es-CO")}
            </p>
          )}
          {config?.last_error && (
            <p className="rounded-lg bg-rose-50 p-2 text-[11px] text-rose-700">
              Último error: {config.last_error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testingConn || !emailAddress}
              className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              {testingConn ? "Probando..." : "Probar conexión (solo lectura)"}
            </button>
            <button
              type="submit"
              disabled={savingConfig}
              className="rounded-xl bg-navy-900 px-4 py-2 font-semibold text-white hover:bg-navy-800"
            >
              {savingConfig ? "Guardando..." : "Guardar Configuración"}
            </button>
          </div>
        </form>
      )}

      {/* Tab 3: Manual Fallback */}
      {tab === "manual" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleManualText}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-sm"
          >
            <h3 className="text-sm font-bold text-navy-900">Pegar contenido de un correo</h3>
            <input
              value={manualSender}
              onChange={(e) => setManualSender(e.target.value)}
              placeholder="Remitente (opcional)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <input
              required
              value={manualSubject}
              onChange={(e) => setManualSubject(e.target.value)}
              placeholder="Asunto del correo *"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <textarea
              required
              rows={6}
              value={manualBody}
              onChange={(e) => setManualBody(e.target.value)}
              placeholder="Pega aquí el texto del correo para que el agente extraiga radicado, fecha límite y prioridad..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <button
              type="submit"
              disabled={ingesting}
              className="rounded-xl bg-navy-900 px-4 py-2 font-semibold text-white"
            >
              {ingesting ? "Analizando..." : "Analizar y Proponer Tarea"}
            </button>
          </form>

          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center">
            <FileUp className="mb-3 h-10 w-10 text-navy-800" />
            <h3 className="text-sm font-bold text-navy-900">Subir archivo de Outlook (.eml o .msg)</h3>
            <p className="mt-1 max-w-xs text-xs text-slate-500">
              Arrastra o selecciona un correo guardado desde Outlook. El agente extraerá los datos clave
              para tu revisión.
            </p>
            <label className="mt-4 cursor-pointer rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800">
              Seleccionar archivo .eml / .msg
              <input
                type="file"
                accept=".eml,.msg"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}
    </AppShell>
  );
}
