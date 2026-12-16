export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

export const TOKEN_KEY = "crm_secgen_token";

export interface UserPublic {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: "supervisor" | "collaborator" | string;
  must_change_password?: boolean;
  is_active: boolean;
}

export interface SubtaskOut {
  id: number;
  task_id: number;
  title: string;
  is_done: boolean;
  position: number;
}

export interface CommentOut {
  id: number;
  task_id: number;
  author_id: number;
  author_name: string;
  content: string;
  created_at: string;
}

export interface TaskOut {
  id: number;
  item_number?: number | null;
  title: string;
  description: string;
  result?: string;
  status: "pendiente" | "en_curso" | "suspendida" | "cumplida";
  priority: "baja" | "media" | "alta" | "urgente";
  category: string;
  responsible_name?: string;
  responsible_origin?: string;
  area?: string;
  dependency?: string;
  assigned_date?: string | null;
  activity_origin?: string;
  reference_code: string | null;
  sort_order?: number | null;
  due_date: string | null;
  alert?: string;
  is_private: boolean;
  creator_id: number;
  creator_name: string;
  assignee_id: number | null;
  assignee_name: string | null;
  assignee_ids?: number[];
  assignee_names?: string[];
  source_email_id: number | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  subtasks: SubtaskOut[];
  comments: CommentOut[];
}

export interface AuditLogOut {
  id: number;
  task_id: number;
  actor_id: number;
  actor_name: string;
  action: string;
  changes_json: Record<string, unknown>;
  created_at: string;
}

export interface NotificationOut {
  id: number;
  user_id: number;
  task_id: number | null;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface DashboardSummary {
  total_tasks: number;
  total_active: number;
  completed_total: number;
  overdue: number;
  due_soon_7d: number;
  no_due_date: number;
  no_responsible: number;
  suspended: number;
  completed_this_week: number;
  by_status: Record<string, number>;
  by_dependency: Record<string, number>;
  by_category: Record<string, number>;
  by_user: Array<{
    user_id: number;
    full_name: string;
    role: string;
    active_count: number;
    overdue_count: number;
    completed_count: number;
  }>;
  urgent_tasks: TaskOut[];
}

export interface CatalogsOut {
  dependencies: string[];
  areas: string[];
  responsibles: string[];
  responsible_origins: string[];
  activity_origins: string[];
}

export interface ExcelImportResult {
  imported: number;
  updated: number;
  skipped: number;
  catalogs_loaded: number;
  message: string;
}

export interface MailConfigOut {
  configured: boolean;
  provider?: "imap" | "ms_graph" | null;
  email_address?: string | null;
  imap_host?: string | null;
  imap_port?: number | null;
  folder?: string | null;
  auto_sync_minutes: number;
  is_enabled: boolean;
  has_secret: boolean;
  graph_app_configured?: boolean;
  last_sync_at?: string | null;
  last_error?: string | null;
}

export interface EmailDraftOut {
  id: number;
  owner_id: number;
  external_message_id: string;
  sender: string;
  subject: string;
  received_at: string | null;
  raw_body: string;
  is_actionable: boolean;
  action_reason: string;
  extracted_json: {
    title?: string;
    description?: string;
    priority?: "baja" | "media" | "alta" | "urgente";
    suggested_due_date?: string | null;
    category?: string;
    reference_code?: string | null;
    confidence?: number;
    engine?: string;
  };
  status: "pending_review" | "approved" | "discarded";
  created_task_id: number | null;
  created_at: string;
}

export interface EmailSyncResponse {
  scanned: number;
  new_proposals: number;
  skipped_duplicates: number;
  non_actionable: number;
  message: string;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (resp.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth/login")) {
    localStorage.removeItem(TOKEN_KEY);
    window.location.href = "/login";
    throw new Error("Sesión expirada");
  }

  if (!resp.ok) {
    let detail = `Error ${resp.status}`;
    try {
      const errData = await resp.json();
      detail = errData.detail || detail;
    } catch {
      // ignore non-json
    }
    throw new Error(detail);
  }

  if (resp.status === 204) {
    return undefined as T;
  }
  return resp.json() as Promise<T>;
}

export async function downloadExcelExport(): Promise<void> {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
  const resp = await fetch(`${API_BASE}/api/tasks/export-excel`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) {
    throw new Error("No se pudo exportar el archivo Excel");
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Tablero_Seguimiento_Secretaria_General.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function downloadCsvExport(): Promise<void> {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
  const resp = await fetch(`${API_BASE}/api/tasks/export`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) {
    throw new Error("No se pudo exportar el archivo CSV");
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "crm_secretaria_general_tareas.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
