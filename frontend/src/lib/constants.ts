export const STATUS_COLUMNS = [
  { key: "pendiente", label: "Pendiente", dot: "bg-slate-400", pill: "bg-slate-100 text-slate-700" },
  { key: "en_progreso", label: "En Progreso", dot: "bg-blue-500", pill: "bg-blue-50 text-blue-700" },
  { key: "en_revision", label: "En Revisión / V.B.", dot: "bg-amber-500", pill: "bg-amber-50 text-amber-800" },
  { key: "bloqueada", label: "Bloqueada", dot: "bg-rose-500", pill: "bg-rose-50 text-rose-700" },
  { key: "completada", label: "Completada", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700" },
] as const;

export const PRIORITIES = [
  { key: "baja", label: "Baja", badge: "bg-slate-100 text-slate-600" },
  { key: "media", label: "Media", badge: "bg-sky-50 text-sky-700" },
  { key: "alta", label: "Alta", badge: "bg-amber-50 text-amber-700" },
  { key: "urgente", label: "Urgente", badge: "bg-rose-100 text-rose-800 font-semibold" },
] as const;

export const CATEGORIES = [
  "Actos Administrativos",
  "Comités",
  "Requerimientos",
  "Contratación",
  "Despacho",
  "General",
] as const;

export function getStatusMeta(status: string) {
  return STATUS_COLUMNS.find((s) => s.key === status) || STATUS_COLUMNS[0];
}

export function getPriorityMeta(priority: string) {
  return PRIORITIES.find((p) => p.key === priority) || PRIORITIES[1];
}

export function isTaskOverdue(dueDate: string | null, status: string): boolean {
  if (!dueDate || status === "completada") return false;
  return new Date(dueDate).getTime() < Date.now();
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return "Sin fecha";
  return new Date(iso).toLocaleDateString("es-CO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
