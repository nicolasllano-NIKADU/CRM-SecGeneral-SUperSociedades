"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckSquare,
  Clock,
  Download,
  EyeOff,
  History,
  LayoutGrid,
  List,
  Plus,
  Search,
  Send,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  apiFetch,
  AuditLogOut,
  CatalogsOut,
  downloadExcelExport,
  ExcelImportResult,
  TaskOut,
  UserPublic,
} from "@/lib/api";
import {
  ACTIVITY_ORIGINS,
  CATEGORIES,
  formatShortDate,
  getAlertBadge,
  getPriorityMeta,
  getStatusMeta,
  isTaskOverdue,
  PRIORITIES,
  RESPONSIBLE_ORIGINS,
  STATUS_COLUMNS,
} from "@/lib/constants";

export default function TableroPage() {
  const [tasks, setTasks] = useState<TaskOut[]>([]);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [catalogs, setCatalogs] = useState<CatalogsOut>({
    dependencies: [],
    areas: [],
    responsibles: [],
    responsible_origins: [],
    activity_origins: [],
  });
  const [viewMode, setViewMode] = useState<"list" | "kanban">("list");
  const [mobileStatus, setMobileStatus] = useState<string>("pendiente");
  const [search, setSearch] = useState("");
  const [filterAssignee, setFilterAssignee] = useState<string>("");
  const [filterDependency, setFilterDependency] = useState<string>("");
  const [filterStatus, setFilterStatus] = useState<string>("");
  const [filterQuick, setFilterQuick] = useState<"" | "overdue" | "no_due_date" | "no_responsible">("");

  const [banner, setBanner] = useState("");
  const [importing, setImporting] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskOut | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogOut[]>([]);
  const [newSubtask, setNewSubtask] = useState("");
  const [newComment, setNewComment] = useState("");
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);

  // Drawer editable fields for Seguimiento / Resultado / Responsable ejecución
  const [editResp, setEditResp] = useState("");
  const [editRespOrigin, setEditRespOrigin] = useState("");
  const [editDep, setEditDep] = useState("");
  const [editArea, setEditArea] = useState("");
  const [editSeg, setEditSeg] = useState("");
  const [editRes, setEditRes] = useState("");
  const [editDue, setEditDue] = useState("");

  // New task form state
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formResult, setFormResult] = useState("");
  const [formRespName, setFormRespName] = useState("");
  const [formRespOrigin, setFormRespOrigin] = useState("Validado");
  const [formDep, setFormDep] = useState("Secretaría General");
  const [formArea, setFormArea] = useState("");
  const [formActOrigin, setFormActOrigin] = useState("Otro");
  const [formPriority, setFormPriority] = useState<"baja" | "media" | "alta" | "urgente">("media");
  const [formRef, setFormRef] = useState("");
  const [formDue, setFormDue] = useState("");
  const [formAssignees, setFormAssignees] = useState<number[]>([]);
  const [formPrivate, setFormPrivate] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (filterAssignee) params.set("assignee_id", filterAssignee);
    if (filterDependency) params.set("dependency", filterDependency);
    if (filterStatus) params.set("status", filterStatus);
    if (filterQuick === "overdue") params.set("overdue", "true");
    if (filterQuick === "no_due_date") params.set("no_due_date", "true");
    if (filterQuick === "no_responsible") params.set("no_responsible", "true");
    const qs = params.toString() ? `?${params.toString()}` : "";

    const [tList, uList, cats] = await Promise.all([
      apiFetch<TaskOut[]>(`/api/tasks${qs}`),
      apiFetch<UserPublic[]>("/api/auth/users"),
      apiFetch<CatalogsOut>("/api/tasks/catalogs"),
    ]);
    setTasks(tList);
    setUsers(uList);
    setCatalogs(cats);
  }, [search, filterAssignee, filterDependency, filterStatus, filterQuick]);

  useEffect(() => {
    loadData().catch(() => undefined);
  }, [loadData]);

  const syncDrawerFields = (task: TaskOut) => {
    setEditResp(task.responsible_name || "");
    setEditRespOrigin(task.responsible_origin || "");
    setEditDep(task.dependency || task.category || "");
    setEditArea(task.area || "");
    setEditSeg(task.description || "");
    setEditRes(task.result || "");
    setEditDue(task.due_date ? task.due_date.slice(0, 10) : "");
  };

  const openDetail = async (task: TaskOut) => {
    setSelectedTask(task);
    syncDrawerFields(task);
    try {
      const logs = await apiFetch<AuditLogOut[]>(`/api/tasks/${task.id}/audit`);
      setAuditLogs(logs);
    } catch {
      setAuditLogs([]);
    }
  };

  const refreshSelected = async (taskId: number) => {
    const [updated, logs] = await Promise.all([
      apiFetch<TaskOut>(`/api/tasks/${taskId}`),
      apiFetch<AuditLogOut[]>(`/api/tasks/${taskId}/audit`),
    ]);
    setSelectedTask(updated);
    syncDrawerFields(updated);
    setAuditLogs(logs);
    setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await apiFetch<TaskOut>("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: formTitle,
          description: formDesc,
          result: formResult,
          responsible_name: formRespName,
          responsible_origin: formRespOrigin,
          dependency: formDep,
          category: formDep,
          area: formArea,
          activity_origin: formActOrigin,
          priority: formPriority,
          reference_code: formRef || null,
          due_date: formDue ? new Date(`${formDue}T17:00:00`).toISOString() : null,
          assignee_ids: formAssignees,
          is_private: formPrivate,
        }),
      });
      setTasks((prev) => [created, ...prev]);
      setNewOpen(false);
      setFormTitle("");
      setFormDesc("");
      setFormResult("");
      setFormRespName("");
      setFormArea("");
      setFormRef("");
      setFormDue("");
      setFormAssignees([]);
      setFormPrivate(false);
    } finally {
      setSaving(false);
    }
  };

  const handlePatchTask = async (taskId: number, patch: Record<string, unknown>) => {
    const updated = await apiFetch<TaskOut>(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    if (selectedTask?.id === taskId) {
      await refreshSelected(taskId);
    }
  };

  const handleSaveDetails = async () => {
    if (!selectedTask) return;
    await handlePatchTask(selectedTask.id, {
      responsible_name: editResp,
      responsible_origin: editRespOrigin,
      dependency: editDep,
      area: editArea,
      description: editSeg,
      result: editRes,
      due_date: editDue ? new Date(`${editDue}T17:00:00`).toISOString() : null,
      clear_due_date: !editDue,
    });
    setBanner("Cambios guardados y registrados en la bitácora.");
  };

  const handleDeleteTask = async (taskId: number) => {
    if (!confirm("¿Eliminar esta actividad permanentemente?")) return;
    await apiFetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    setSelectedTask(null);
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !newSubtask.trim()) return;
    await apiFetch(`/api/tasks/${selectedTask.id}/subtasks`, {
      method: "POST",
      body: JSON.stringify({ title: newSubtask.trim() }),
    });
    setNewSubtask("");
    await refreshSelected(selectedTask.id);
  };

  const handleToggleSubtask = async (subId: number, currentDone: boolean) => {
    if (!selectedTask) return;
    await apiFetch(`/api/tasks/${selectedTask.id}/subtasks/${subId}`, {
      method: "PATCH",
      body: JSON.stringify({ is_done: !currentDone }),
    });
    await refreshSelected(selectedTask.id);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !newComment.trim()) return;
    await apiFetch(`/api/tasks/${selectedTask.id}/comments`, {
      method: "POST",
      body: JSON.stringify({ content: newComment.trim() }),
    });
    setNewComment("");
    await refreshSelected(selectedTask.id);
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setBanner("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch<ExcelImportResult>("/api/tasks/import-excel", {
        method: "POST",
        body: fd,
      });
      setBanner(res.message);
      await loadData();
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  const dependencyOptions = catalogs.dependencies.length ? catalogs.dependencies : [...CATEGORIES];
  const respOriginOptions = catalogs.responsible_origins.length
    ? catalogs.responsible_origins
    : [...RESPONSIBLE_ORIGINS];
  const actOriginOptions = catalogs.activity_origins.length
    ? catalogs.activity_origins
    : [...ACTIVITY_ORIGINS];

  return (
    <AppShell>
      {/* Datalists for Excel catalog autocomplete */}
      <datalist id="crm-responsibles-list">
        {catalogs.responsibles.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <datalist id="crm-areas-list">
        {catalogs.areas.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>

      {/* Top Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-navy-900 md:text-2xl">
            Actividades ({tasks.length})
          </h2>
          <p className="text-xs text-slate-500">
            Control operativo por dependencia, responsable de ejecución y seguimiento interno
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
            <Upload className="h-3.5 w-3.5" />
            {importing ? "Importando..." : "Importar .xlsx"}
            <input type="file" accept=".xlsx" onChange={handleImportExcel} className="hidden" />
          </label>
          <button
            onClick={() => downloadExcelExport().catch(() => undefined)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> Exportar .xlsx
          </button>

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            <button
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === "list" ? "bg-navy-900 text-white" : "text-slate-600"
              }`}
            >
              <List className="h-3.5 w-3.5" /> Lista
            </button>
            <button
              onClick={() => setViewMode("kanban")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === "kanban" ? "bg-navy-900 text-white" : "text-slate-600"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Kanban
            </button>
          </div>

          <button
            onClick={() => setNewOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" /> Nueva Actividad
          </button>
        </div>
      </div>

      {banner && (
        <div className="mb-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
          <span>{banner}</span>
          <button onClick={() => setBanner("")}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="mb-4 grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar actividad, responsable, área, código..."
            className="w-full rounded-xl border border-slate-200 py-1.5 pl-9 pr-3 text-xs outline-none focus:border-navy-700"
          />
        </div>
        <select
          value={filterDependency}
          onChange={(e) => setFilterDependency(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-navy-700"
        >
          <option value="">Todas las dependencias</option>
          {dependencyOptions.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={filterAssignee}
          onChange={(e) => setFilterAssignee(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-navy-700"
        >
          <option value="">Seguimiento interno (todos)</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-navy-700"
        >
          <option value="">Todos los estados</option>
          {STATUS_COLUMNS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          value={filterQuick}
          onChange={(e) => setFilterQuick(e.target.value as typeof filterQuick)}
          className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-navy-700"
        >
          <option value="">Todas las alertas</option>
          <option value="overdue">Solo vencidas</option>
          <option value="no_due_date">Sin fecha límite</option>
          <option value="no_responsible">Sin responsable</option>
        </select>
      </div>

      {/* Kanban View (4 exact Excel columns) */}
      {viewMode === "kanban" ? (
        <>
          <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 md:hidden">
            {STATUS_COLUMNS.map((col) => {
              const count = tasks.filter((t) => t.status === col.key).length;
              return (
                <button
                  key={col.key}
                  onClick={() => setMobileStatus(col.key)}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    mobileStatus === col.key
                      ? "bg-navy-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {col.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            {STATUS_COLUMNS.map((col) => {
              const colTasks = tasks.filter((t) => t.status === col.key);
              const hiddenOnMobile = mobileStatus !== col.key ? "hidden md:flex" : "flex";
              return (
                <div
                  key={col.key}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedTaskId !== null) {
                      handlePatchTask(draggedTaskId, { status: col.key });
                      setDraggedTaskId(null);
                    }
                  }}
                  className={`${hiddenOnMobile} min-h-[420px] flex-col rounded-2xl border border-slate-200 bg-slate-100/70 p-2.5`}
                >
                  <div className="mb-2.5 flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
                      <h3 className="text-xs font-bold text-slate-700">{col.label}</h3>
                    </div>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600 shadow-sm">
                      {colTasks.length}
                    </span>
                  </div>

                  <div className="max-h-[70vh] space-y-2.5 overflow-y-auto pr-0.5">
                    {colTasks.map((task) => {
                      const pr = getPriorityMeta(task.priority);
                      const overdue = isTaskOverdue(task.due_date, task.status);
                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={() => setDraggedTaskId(task.id)}
                          onClick={() => openDetail(task)}
                          className="cursor-pointer rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-navy-700/40 hover:shadow"
                        >
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                            <div className="flex items-center gap-1.5">
                              {task.item_number && (
                                <span className="font-mono text-[10px] font-bold text-slate-400">
                                  #{task.item_number}
                                </span>
                              )}
                              <span className={`rounded px-1.5 py-0.5 text-[10px] ${pr.badge}`}>
                                {pr.label}
                              </span>
                            </div>
                            {task.is_private ? (
                              <span className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-white">
                                <EyeOff className="h-2.5 w-2.5" /> Privada
                              </span>
                            ) : (
                              <span className={`rounded px-1.5 py-0.5 text-[10px] ${getAlertBadge(task.alert || "")}`}>
                                {task.alert}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-bold text-slate-800 line-clamp-2">{task.title}</p>
                          <p className="mt-1 truncate text-[11px] text-slate-500">
                            {task.responsible_name || "Sin responsable"}
                          </p>
                          <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                            <span className="truncate">{task.dependency || task.category}</span>
                            {task.due_date && (
                              <span
                                className={`inline-flex shrink-0 items-center gap-0.5 ${
                                  overdue ? "font-bold text-rose-600" : ""
                                }`}
                              >
                                <Clock className="h-3 w-3" />
                                {formatShortDate(task.due_date)}
                              </span>
                            )}
                          </div>
                          {task.assignee_name && (
                            <p className="mt-1.5 truncate border-t border-slate-100 pt-1 text-[10px] font-medium text-navy-800">
                              Control: {task.assignee_name}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        /* List View (Excel-parity table) */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-3">N.°</th>
                  <th className="px-3 py-3">Actividad</th>
                  <th className="px-3 py-3">Responsable (Ejecución)</th>
                  <th className="px-3 py-3">Seguimiento Interno</th>
                  <th className="px-3 py-3">Estado</th>
                  <th className="px-3 py-3">Prioridad</th>
                  <th className="px-3 py-3">Fecha Límite</th>
                  <th className="px-3 py-3">Alerta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tasks.map((t) => {
                  const st = getStatusMeta(t.status);
                  const pr = getPriorityMeta(t.priority);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => openDetail(t)}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="px-3 py-2.5 font-mono text-slate-500">
                        {t.item_number ?? t.id}
                      </td>
                      <td className="max-w-md px-3 py-2.5">
                        <p className="font-semibold text-slate-800 line-clamp-2">{t.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {t.dependency || t.category}
                          {t.area ? ` • ${t.area}` : ""}
                          {t.reference_code ? ` • ${t.reference_code}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {t.responsible_name || <span className="text-slate-400">Sin asignar</span>}
                      </td>
                      <td className="px-3 py-2.5 text-navy-800">
                        {t.assignee_name || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className={`rounded-md px-2 py-0.5 ${st.pill}`}>{st.label}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className={`rounded-md px-2 py-0.5 ${pr.badge}`}>{pr.label}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                        {formatShortDate(t.due_date)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className={`rounded-md px-2 py-0.5 text-[11px] ${getAlertBadge(t.alert || "")}`}>
                          {t.alert}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Task Modal */}
      {newOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleCreateTask}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-navy-900">Nueva Actividad Administrativa</h3>
              <button type="button" onClick={() => setNewOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">Actividad *</label>
                <input
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Descripción breve de la actividad..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-navy-700"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Responsable de ejecución (Directorio)
                </label>
                <input
                  list="crm-responsibles-list"
                  value={formRespName}
                  onChange={(e) => setFormRespName(e.target.value)}
                  placeholder="Buscar o escribir nombre..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Origen del responsable
                </label>
                <select
                  value={formRespOrigin}
                  onChange={(e) => setFormRespOrigin(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                >
                  {respOriginOptions.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Dependencia</label>
                <select
                  value={formDep}
                  onChange={(e) => setFormDep(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                >
                  {dependencyOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Área</label>
                <input
                  list="crm-areas-list"
                  value={formArea}
                  onChange={(e) => setFormArea(e.target.value)}
                  placeholder="Ej. Dirección de Talento Humano"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Prioridad</label>
                <select
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value as typeof formPriority)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Fecha de cumplimiento
                </label>
                <input
                  type="date"
                  value={formDue}
                  onChange={(e) => setFormDue(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Origen de la actividad
                </label>
                <select
                  value={formActOrigin}
                  onChange={(e) => setFormActOrigin(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                >
                  {actOriginOptions.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Código de origen / Radicado
                </label>
                <input
                  value={formRef}
                  onChange={(e) => setFormRef(e.target.value)}
                  placeholder="Ej. SG-028"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">
                  Seguimiento interno (Secretaría General — uno o varios)
                </label>
                <div className="flex flex-wrap gap-2">
                  {users.map((u) => {
                    const active = formAssignees.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setFormAssignees((prev) =>
                            active ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                          )
                        }
                        className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? "border-navy-900 bg-navy-900 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {u.full_name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">Seguimiento</label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">Resultado</label>
                <textarea
                  rows={2}
                  value={formResult}
                  onChange={(e) => setFormResult(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={formPrivate}
                  onChange={(e) => setFormPrivate(e.target.checked)}
                />
                <span>
                  <strong>Actividad privada</strong> (visible solo para ti y los asignados a seguimiento interno)
                </span>
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white"
              >
                {saving ? "Guardando..." : "Crear Actividad"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Task Detail Drawer */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 pr-3">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  N.° {selectedTask.item_number ?? selectedTask.id} •{" "}
                  {selectedTask.activity_origin || "Actividad"}
                  {selectedTask.reference_code ? ` • ${selectedTask.reference_code}` : ""}
                </span>
                <h3 className="text-base font-bold text-navy-900">{selectedTask.title}</h3>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  onClick={() => handleDeleteTask(selectedTask.id)}
                  title="Eliminar actividad"
                  className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setSelectedTask(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              {/* Quick Controls */}
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-500">Estado</label>
                  <select
                    value={selectedTask.status}
                    onChange={(e) => handlePatchTask(selectedTask.id, { status: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-medium"
                  >
                    {STATUS_COLUMNS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-500">Prioridad</label>
                  <select
                    value={selectedTask.priority}
                    onChange={(e) => handlePatchTask(selectedTask.id, { priority: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-medium"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block font-semibold text-slate-500">
                    Seguimiento interno — Secretaría General (clic para asignar/quitar)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {users.map((u) => {
                      const currentIds =
                        selectedTask.assignee_ids ??
                        (selectedTask.assignee_id ? [selectedTask.assignee_id] : []);
                      const active = currentIds.includes(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            const nextIds = active
                              ? currentIds.filter((id) => id !== u.id)
                              : [...currentIds, u.id];
                            handlePatchTask(selectedTask.id, { assignee_ids: nextIds });
                          }}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                            active
                              ? "border-navy-900 bg-navy-900 text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {u.full_name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Editable Excel Metadata */}
              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 p-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Responsable de ejecución
                  </label>
                  <input
                    list="crm-responsibles-list"
                    value={editResp}
                    onChange={(e) => setEditResp(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Origen del responsable
                  </label>
                  <select
                    value={editRespOrigin}
                    onChange={(e) => setEditRespOrigin(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  >
                    <option value="">Sin especificar</option>
                    {respOriginOptions.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">Dependencia</label>
                  <select
                    value={editDep}
                    onChange={(e) => setEditDep(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  >
                    <option value="">Sin especificar</option>
                    {dependencyOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">Área</label>
                  <input
                    list="crm-areas-list"
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-600">
                    Fecha de cumplimiento
                  </label>
                  <input
                    type="date"
                    value={editDue}
                    onChange={(e) => setEditDue(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
                <div className="flex items-end">
                  <span className={`rounded-lg px-2.5 py-1.5 text-xs ${getAlertBadge(selectedTask.alert || "")}`}>
                    Alerta: {selectedTask.alert}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-600">Seguimiento</label>
                  <textarea
                    rows={3}
                    value={editSeg}
                    onChange={(e) => setEditSeg(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-600">Resultado</label>
                  <textarea
                    rows={2}
                    value={editRes}
                    onChange={(e) => setEditRes(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleSaveDetails}
                    className="rounded-xl bg-navy-900 px-4 py-1.5 font-semibold text-white hover:bg-navy-800"
                  >
                    Guardar cambios
                  </button>
                </div>
              </div>

              {/* Subtasks */}
              <div>
                <h4 className="mb-2 font-bold text-slate-700">Subtareas / Checklist</h4>
                <div className="space-y-1.5">
                  {selectedTask.subtasks.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => handleToggleSubtask(sub.id, sub.is_done)}
                      className="flex w-full items-center gap-2 rounded-lg border border-slate-100 px-2.5 py-2 text-left hover:bg-slate-50"
                    >
                      {sub.is_done ? (
                        <CheckSquare className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400" />
                      )}
                      <span className={sub.is_done ? "text-slate-400 line-through" : "text-slate-700"}>
                        {sub.title}
                      </span>
                    </button>
                  ))}
                </div>
                <form onSubmit={handleAddSubtask} className="mt-2 flex gap-2">
                  <input
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    placeholder="Añadir paso o subtarea..."
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 outline-none focus:border-navy-700"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-slate-800 px-3 py-1.5 font-semibold text-white"
                  >
                    Añadir
                  </button>
                </form>
              </div>

              {/* Comments */}
              <div>
                <h4 className="mb-2 font-bold text-slate-700">Comentarios de Seguimiento</h4>
                <div className="space-y-2">
                  {selectedTask.comments.map((c) => (
                    <div key={c.id} className="rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                      <div className="flex justify-between text-[11px] font-semibold text-slate-700">
                        <span>{c.author_name}</span>
                        <span className="font-normal text-slate-400">
                          {new Date(c.created_at).toLocaleString("es-CO")}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700">{c.content}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddComment} className="mt-2 flex gap-2">
                  <input
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Escribir avance u observación..."
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 outline-none focus:border-navy-700"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-navy-900 px-3 py-1.5 font-semibold text-white"
                  >
                    <Send className="h-3.5 w-3.5" /> Enviar
                  </button>
                </form>
              </div>

              {/* Audit Log */}
              <div>
                <div className="mb-2 flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-navy-800" />
                  <h4 className="font-bold text-slate-700">Bitácora de Auditoría</h4>
                </div>
                <div className="space-y-1.5 border-l-2 border-slate-200 pl-3">
                  {auditLogs.map((a) => (
                    <div key={a.id} className="text-[11px] text-slate-600">
                      <span className="font-semibold text-slate-800">{a.actor_name}</span>{" "}
                      <span>({a.action})</span> —{" "}
                      <span className="text-slate-400">
                        {new Date(a.created_at).toLocaleString("es-CO")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
