"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Download,
  FolderKanban,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch, DashboardSummary, downloadCsvExport } from "@/lib/api";
import { formatShortDate, getPriorityMeta, getStatusMeta, isTaskOverdue } from "@/lib/constants";

export default function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    apiFetch<DashboardSummary>("/api/dashboard/summary")
      .then(setSummary)
      .catch((err) => setError(err instanceof Error ? err.message : "Error cargando dashboard"));
  }, []);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadCsvExport();
    } finally {
      setExporting(false);
    }
  };

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-navy-900 md:text-2xl">Panel de Control Administrativo</h2>
          <p className="text-xs text-slate-500 md:text-sm">
            Resumen ejecutivo de seguimiento y control para la Secretaría General
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleExport}
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-navy-800" />
            {exporting ? "Exportando..." : "Exportar CSV/Excel"}
          </button>
          <Link
            href="/tablero"
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-navy-800"
          >
            <FolderKanban className="h-4 w-4" />
            Ir al Tablero
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!summary ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <KpiCard
              title="Activas"
              value={summary.total_active}
              icon={<FolderKanban className="h-4 w-4 text-navy-800" />}
              tone="border-slate-200 bg-white"
            />
            <KpiCard
              title="Vencidas"
              value={summary.overdue}
              icon={<AlertTriangle className="h-4 w-4 text-rose-600" />}
              tone="border-rose-200 bg-rose-50/60"
            />
            <KpiCard
              title="Vencen en 48h"
              value={summary.due_soon_48h}
              icon={<Clock className="h-4 w-4 text-amber-600" />}
              tone="border-amber-200 bg-amber-50/60"
            />
            <KpiCard
              title="Bloqueadas"
              value={summary.blocked}
              icon={<Ban className="h-4 w-4 text-rose-600" />}
              tone="border-slate-200 bg-white"
            />
            <KpiCard
              title="Completadas (7d)"
              value={summary.completed_this_week}
              icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              tone="border-emerald-200 bg-emerald-50/50"
            />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {/* Workload per team member */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-bold text-navy-900">Carga por Integrante</h3>
              <p className="mb-4 text-xs text-slate-500">Distribución actual de tareas asignadas</p>
              <div className="space-y-3">
                {summary.by_user.map((u) => (
                  <div key={u.user_id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold text-slate-800">{u.full_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {u.role === "supervisor" ? "Supervisor" : "Colaborador"}
                        </p>
                      </div>
                      <span className="rounded-lg bg-navy-900/10 px-2.5 py-1 text-xs font-bold text-navy-900">
                        {u.active_count} activas
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-4 text-[11px] text-slate-600">
                      <span className={u.overdue_count > 0 ? "font-semibold text-rose-600" : ""}>
                        Vencidas: {u.overdue_count}
                      </span>
                      <span>Completadas: {u.completed_count}</span>
                    </div>
                  </div>
                ))}
              </div>

              <h4 className="mt-6 text-xs font-bold uppercase tracking-wider text-slate-500">
                Por Categoría
              </h4>
              <div className="mt-2 space-y-1.5">
                {Object.entries(summary.by_category).length === 0 ? (
                  <p className="text-xs text-slate-400">Aún no hay tareas registradas.</p>
                ) : (
                  Object.entries(summary.by_category).map(([cat, count]) => (
                    <div key={cat} className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">{cat}</span>
                      <span className="font-semibold text-slate-800">{count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Urgent / attention required tasks */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-navy-900">Foco Prioritario y Vencimientos</h3>
                  <p className="text-xs text-slate-500">
                    Tareas vencidas, próximas a vencer, bloqueadas o marcadas como urgentes
                  </p>
                </div>
                <Link
                  href="/tablero"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:underline"
                >
                  Ver todas <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {summary.urgent_tasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                  Sin alertas prioritarias pendientes. ¡Buen ritmo de control!
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {summary.urgent_tasks.map((t) => {
                    const st = getStatusMeta(t.status);
                    const pr = getPriorityMeta(t.priority);
                    const overdue = isTaskOverdue(t.due_date, t.status);
                    return (
                      <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-md px-2 py-0.5 text-[11px] ${pr.badge}`}>
                              {pr.label}
                            </span>
                            <span className={`rounded-md px-2 py-0.5 text-[11px] ${st.pill}`}>
                              {st.label}
                            </span>
                            {t.reference_code && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono text-slate-600">
                                {t.reference_code}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate text-sm font-semibold text-slate-800">{t.title}</p>
                          <p className="text-xs text-slate-500">
                            Responsable: {t.assignee_name || "Sin asignar"} • {t.category}
                          </p>
                        </div>
                        <div className="text-right">
                          <span
                            className={`text-xs font-medium ${
                              overdue ? "font-bold text-rose-600" : "text-slate-500"
                            }`}
                          >
                            {overdue ? "Vencida: " : "Límite: "}
                            {formatShortDate(t.due_date)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}

function KpiCard({
  title,
  value,
  icon,
  tone,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  tone: string;
}) {
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${tone}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500">{title}</span>
        {icon}
      </div>
      <p className="mt-2 text-2xl font-bold text-navy-900">{value}</p>
    </div>
  );
}
