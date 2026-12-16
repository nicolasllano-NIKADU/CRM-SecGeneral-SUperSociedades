"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarOff,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Upload,
  UserX,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  apiFetch,
  DashboardSummary,
  downloadExcelExport,
  ExcelImportResult,
} from "@/lib/api";
import { formatShortDate, getAlertBadge } from "@/lib/constants";

export default function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadSummary = useCallback(() => {
    apiFetch<DashboardSummary>("/api/dashboard/summary")
      .then(setSummary)
      .catch((err) => setError(err instanceof Error ? err.message : "Error cargando dashboard"));
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleExportExcel = async () => {
    setExporting(true);
    setError("");
    try {
      await downloadExcelExport();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error exportando Excel");
    } finally {
      setExporting(false);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setError("");
    setBanner("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch<ExcelImportResult>("/api/tasks/import-excel", {
        method: "POST",
        body: fd,
      });
      setBanner(res.message);
      loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo importar el archivo Excel");
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-navy-900 md:text-2xl">
            Tablero de Seguimiento — Secretaría General
          </h2>
          <p className="text-xs text-slate-500 md:text-sm">
            Indicadores de control alineados con el tablero oficial de actividades
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 shadow-sm transition hover:bg-emerald-100">
            <Upload className="h-4 w-4" />
            {importing ? "Importando..." : "Importar Excel (.xlsx)"}
            <input
              type="file"
              accept=".xlsx"
              onChange={handleImportExcel}
              disabled={importing}
              className="hidden"
            />
          </label>
          <button
            onClick={handleExportExcel}
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-navy-800" />
            {exporting ? "Exportando..." : "Exportar Excel (.xlsx)"}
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

      {banner && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
          {banner}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {!summary ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      ) : (
        <>
          {/* 6 KPI Cards matching Excel Tablero */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard
              title="Total actividades"
              value={summary.total_tasks}
              icon={<FileSpreadsheet className="h-4 w-4 text-navy-800" />}
              tone="border-slate-200 bg-white"
            />
            <KpiCard
              title="Cumplidas"
              value={summary.completed_total}
              icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              tone="border-emerald-200 bg-emerald-50/50"
            />
            <KpiCard
              title="Vencidas"
              value={summary.overdue}
              icon={<AlertTriangle className="h-4 w-4 text-rose-600" />}
              tone="border-rose-200 bg-rose-50/60"
            />
            <KpiCard
              title="Vencen en 7 días"
              value={summary.due_soon_7d}
              icon={<Clock className="h-4 w-4 text-amber-600" />}
              tone="border-amber-200 bg-amber-50/60"
            />
            <KpiCard
              title="Sin fecha límite"
              value={summary.no_due_date}
              icon={<CalendarOff className="h-4 w-4 text-slate-500" />}
              tone="border-slate-200 bg-white"
            />
            <KpiCard
              title="Sin responsable"
              value={summary.no_responsible}
              icon={<UserX className="h-4 w-4 text-slate-500" />}
              tone="border-slate-200 bg-white"
            />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {/* Internal seguimiento team & Dependencias */}
            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-bold text-navy-900">Seguimiento Interno (Equipo CRM)</h3>
                <p className="mb-3 text-xs text-slate-500">Actividades bajo control de cada integrante</p>
                <div className="space-y-2.5">
                  {summary.by_user.map((u) => (
                    <div key={u.user_id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-slate-800">{u.full_name}</p>
                        <span className="rounded-lg bg-navy-900/10 px-2 py-0.5 text-[11px] font-bold text-navy-900">
                          {u.active_count} activas
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-4 text-[11px] text-slate-600">
                        <span className={u.overdue_count > 0 ? "font-semibold text-rose-600" : ""}>
                          Vencidas: {u.overdue_count}
                        </span>
                        <span>Cumplidas: {u.completed_count}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="mb-3 text-sm font-bold text-navy-900">Actividades por Dependencia</h3>
                <div className="space-y-1.5 text-xs">
                  {Object.entries(summary.by_dependency)
                    .sort((a, b) => b[1] - a[1])
                    .map(([dep, count]) => (
                      <div key={dep} className="flex items-center justify-between gap-2">
                        <span className="truncate text-slate-600">{dep}</span>
                        <span className="shrink-0 font-semibold text-slate-800">{count}</span>
                      </div>
                    ))}
                </div>
              </div>
            </div>

            {/* Vencimientos Table (matches Excel Tablero bottom section) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-navy-900">
                    Vencimientos: actividades sin terminar con fecha límite
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ordenadas por fecha de cumplimiento (hasta 60)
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
                  No hay actividades pendientes con fecha límite. Puedes cargar el Excel oficial con el
                  botón &ldquo;Importar Excel (.xlsx)&rdquo;.
                </div>
              ) : (
                <div className="max-h-[540px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2">N.°</th>
                        <th className="px-2.5 py-2">Actividad</th>
                        <th className="px-2.5 py-2">Fecha límite</th>
                        <th className="px-2.5 py-2">Alerta</th>
                        <th className="px-2.5 py-2">Responsable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.urgent_tasks.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="px-2.5 py-2 font-mono text-slate-500">
                            {t.item_number ?? t.id}
                          </td>
                          <td className="px-2.5 py-2">
                            <p className="font-semibold text-slate-800 line-clamp-2">{t.title}</p>
                            <p className="text-[11px] text-slate-400">{t.dependency || t.category}</p>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-slate-600">
                            {formatShortDate(t.due_date)}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2">
                            <span className={`rounded-md px-2 py-0.5 text-[11px] ${getAlertBadge(t.alert || "")}`}>
                              {t.alert || "Sin fecha"}
                            </span>
                          </td>
                          <td className="px-2.5 py-2 text-slate-600">
                            {t.responsible_name || "Sin asignar"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
        <span className="text-[11px] font-semibold text-slate-500">{title}</span>
        {icon}
      </div>
      <p className="mt-2 text-2xl font-bold text-navy-900">{value}</p>
    </div>
  );
}
