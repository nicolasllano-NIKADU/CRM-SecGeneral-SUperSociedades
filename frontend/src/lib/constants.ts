export const STATUS_COLUMNS = [
  { key: "pendiente", label: "Pendiente", dot: "bg-slate-400", pill: "bg-slate-100 text-slate-700" },
  { key: "en_curso", label: "En curso", dot: "bg-blue-500", pill: "bg-blue-50 text-blue-700" },
  { key: "suspendida", label: "Suspendida", dot: "bg-rose-500", pill: "bg-rose-50 text-rose-700" },
  { key: "cumplida", label: "Cumplida", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700" },
] as const;

export const PRIORITIES = [
  { key: "baja", label: "Baja", badge: "bg-slate-100 text-slate-600" },
  { key: "media", label: "Media", badge: "bg-sky-50 text-sky-700" },
  { key: "alta", label: "Alta", badge: "bg-amber-50 text-amber-700" },
  { key: "urgente", label: "Urgente", badge: "bg-rose-100 text-rose-800 font-semibold" },
] as const;

export const CATEGORIES = [
  "Secretaría General",
  "Despacho del Superintendente de Sociedades",
  "Delegatura de Procedimientos de Insolvencia",
  "Delegatura de Asuntos Económicos y Societarios",
  "Delegatura de Supervisión Societaria",
  "Delegatura de Procedimientos Mercantiles",
  "Delegatura de Intervención y Asuntos Financieros Especiales",
  "Intendencias Regionales",
  "Por confirmar",
] as const;

export const RESPONSIBLE_ORIGINS = [
  "Asignado en las notas",
  "Asignado en Planner",
  "Sugerido, por validar",
  "Validado",
  "Sin asignar",
] as const;

export const ACTIVITY_ORIGINS = [
  "Apuntes de diciembre",
  "Instrucción de la Superintendente",
  "Seguimiento documental",
  "Planner de la Secretaría General",
  "Otro",
] as const;

export function getStatusMeta(status: string) {
  return STATUS_COLUMNS.find((s) => s.key === status) || STATUS_COLUMNS[0];
}

export function getPriorityMeta(priority: string) {
  return PRIORITIES.find((p) => p.key === priority) || PRIORITIES[1];
}

export function getAlertBadge(alert: string): string {
  switch (alert) {
    case "Vencida":
      return "bg-rose-100 text-rose-800 font-semibold";
    case "Vence en 7 días":
      return "bg-amber-100 text-amber-800 font-semibold";
    case "Cumplida":
      return "bg-emerald-50 text-emerald-700";
    case "Al día":
      return "bg-sky-50 text-sky-700";
    default:
      return "bg-slate-100 text-slate-500";
  }
}

export function isTaskOverdue(dueDate: string | null, status: string): boolean {
  if (!dueDate || status === "cumplida") return false;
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
