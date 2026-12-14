"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Shield, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch, UserPublic } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface IntegrationsStatus {
  azure_openai_enabled: boolean;
  ms_graph_oauth_enabled: boolean;
  smtp_enabled: boolean;
  environment: string;
}

export default function AdminPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationsStatus | null>(null);
  const [resetTarget, setResetTarget] = useState<UserPublic | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    if (user?.role === "supervisor") {
      apiFetch<UserPublic[]>("/api/admin/users").then(setUsers).catch(() => undefined);
      apiFetch<IntegrationsStatus>("/api/admin/integrations").then(setIntegrations).catch(() => undefined);
    }
  }, [user]);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setFeedback("");
    const res = await apiFetch<{ message: string }>(`/api/admin/users/${resetTarget.id}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ new_password: newPassword }),
    });
    setFeedback(res.message);
    setResetTarget(null);
    setNewPassword("");
  };

  if (user && user.role !== "supervisor") {
    return (
      <AppShell>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
          Acceso restringido: esta sección es exclusiva para supervisores de la Secretaría General.
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mb-6">
        <h2 className="text-xl font-bold text-navy-900 md:text-2xl">Administración y Seguridad</h2>
        <p className="text-xs text-slate-500 md:text-sm">
          Gestión de los 3 usuarios autorizados y estado de integraciones del servidor
        </p>
      </div>

      {feedback && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-4 flex items-center gap-2">
            <Shield className="h-4 w-4 text-navy-800" />
            <h3 className="text-sm font-bold text-navy-900">Usuarios del CRM (3 integrantes)</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-800">{u.full_name}</p>
                  <p className="text-xs text-slate-500">
                    @{u.username} • {u.email} •{" "}
                    <span className="font-medium text-navy-800">
                      {u.role === "supervisor" ? "Supervisor" : "Colaborador"}
                    </span>
                  </p>
                </div>
                <button
                  onClick={() => {
                    setResetTarget(u);
                    setNewPassword("");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Restablecer clave
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 text-sm font-bold text-navy-900">Estado de Integraciones</h3>
          {integrations ? (
            <div className="space-y-3 text-xs">
              <IntegrationRow
                label="Azure OpenAI (Extractor IA)"
                enabled={integrations.azure_openai_enabled}
                fallbackNote="Motor local determinístico activo"
              />
              <IntegrationRow
                label="Microsoft Graph OAuth2"
                enabled={integrations.ms_graph_oauth_enabled}
                fallbackNote="Disponible vía token o IMAP"
              />
              <IntegrationRow
                label="Alertas SMTP"
                enabled={integrations.smtp_enabled}
                fallbackNote="Notificaciones internas activas"
              />
              <p className="pt-2 text-[11px] text-slate-400">
                Entorno: <span className="font-mono">{integrations.environment}</span>
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Cargando estado...</p>
          )}
        </div>
      </div>

      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleReset}
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
          >
            <h4 className="text-sm font-bold text-navy-900">
              Restablecer contraseña: {resetTarget.full_name}
            </h4>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nueva contraseña (mín. 6 caracteres)"
              className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-navy-700"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Guardar clave
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

function IntegrationRow({
  label,
  enabled,
  fallbackNote,
}: {
  label: string;
  enabled: boolean;
  fallbackNote: string;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-slate-700">{label}</span>
        {enabled ? (
          <span className="inline-flex items-center gap-1 text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Activo
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-slate-500">
            <XCircle className="h-3.5 w-3.5" /> Opcional
          </span>
        )}
      </div>
      {!enabled && <p className="mt-1 text-[11px] text-slate-500">{fallbackNote}</p>}
    </div>
  );
}
