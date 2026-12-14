from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


TaskStatus = Literal["pendiente", "en_progreso", "en_revision", "bloqueada", "completada"]
TaskPriority = Literal["baja", "media", "alta", "urgente"]
UserRole = Literal["supervisor", "collaborator"]
MailProvider = Literal["imap", "ms_graph"]


class UserPublic(BaseModel):
    id: int
    username: str
    full_name: str
    email: str
    role: str
    must_change_password: bool = False
    is_active: bool

    model_config = {"from_attributes": True}


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2)
    password: str = Field(..., min_length=3)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=6)


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=6)


class SubtaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=240)
    position: int = 0


class SubtaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    is_done: bool | None = None
    position: int | None = None


class SubtaskOut(BaseModel):
    id: int
    task_id: int
    title: str
    is_done: bool
    position: int

    model_config = {"from_attributes": True}


class CommentCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=4000)


class CommentOut(BaseModel):
    id: int
    task_id: int
    author_id: int
    author_name: str
    content: str
    created_at: datetime


class TaskCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=240)
    description: str = ""
    status: TaskStatus = "pendiente"
    priority: TaskPriority = "media"
    category: str = "General"
    reference_code: str | None = None
    due_date: datetime | None = None
    is_private: bool = False
    assignee_id: int | None = None
    assignee_ids: list[int] | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=240)
    description: str | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    category: str | None = None
    reference_code: str | None = None
    due_date: datetime | None = None
    clear_due_date: bool = False
    is_private: bool | None = None
    assignee_id: int | None = None
    assignee_ids: list[int] | None = None
    unassign: bool = False


class TaskOut(BaseModel):
    id: int
    title: str
    description: str
    status: str
    priority: str
    category: str
    reference_code: str | None
    due_date: datetime | None
    is_private: bool
    creator_id: int
    creator_name: str
    assignee_id: int | None
    assignee_name: str | None
    assignee_ids: list[int] = []
    assignee_names: list[str] = []
    source_email_id: int | None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None
    subtasks: list[SubtaskOut] = []
    comments: list[CommentOut] = []


class AuditLogOut(BaseModel):
    id: int
    task_id: int
    actor_id: int
    actor_name: str
    action: str
    changes_json: dict[str, Any]
    created_at: datetime


class NotificationOut(BaseModel):
    id: int
    user_id: int
    task_id: int | None
    message: str
    is_read: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class MailConfigUpsert(BaseModel):
    provider: MailProvider = "imap"
    email_address: str = Field(..., min_length=3, max_length=180)
    imap_host: str | None = None
    imap_port: int = 993
    secret: str | None = None  # password/app-password or OAuth access/refresh token; optional on update if keeping existing
    folder: str = "INBOX"
    auto_sync_minutes: int = 0
    is_enabled: bool = True


class MailConfigTestRequest(BaseModel):
    provider: MailProvider = "imap"
    email_address: str
    imap_host: str | None = None
    imap_port: int = 993
    secret: str | None = None
    folder: str = "INBOX"


class MailConfigOut(BaseModel):
    configured: bool
    provider: str | None = None
    email_address: str | None = None
    imap_host: str | None = None
    imap_port: int | None = None
    folder: str | None = None
    auto_sync_minutes: int = 0
    is_enabled: bool = False
    has_secret: bool = False
    last_sync_at: datetime | None = None
    last_error: str | None = None


class EmailIngestTextRequest(BaseModel):
    sender: str = ""
    subject: str = Field(..., min_length=1, max_length=400)
    body: str = Field(..., min_length=1)
    received_at: datetime | None = None


class EmailDraftOut(BaseModel):
    id: int
    owner_id: int
    external_message_id: str
    sender: str
    subject: str
    received_at: datetime | None
    raw_body: str
    is_actionable: bool
    action_reason: str
    extracted_json: dict[str, Any]
    status: str
    created_task_id: int | None
    created_at: datetime

    model_config = {"from_attributes": True}


class EmailDraftApproveRequest(BaseModel):
    title: str | None = None
    description: str | None = None
    priority: TaskPriority | None = None
    category: str | None = None
    reference_code: str | None = None
    due_date: datetime | None = None
    is_private: bool = False
    assignee_id: int | None = None
    assignee_ids: list[int] | None = None


class EmailSyncResponse(BaseModel):
    scanned: int
    new_proposals: int
    skipped_duplicates: int
    non_actionable: int
    message: str


class DashboardUserWorkload(BaseModel):
    user_id: int
    full_name: str
    role: str
    active_count: int
    overdue_count: int
    completed_count: int


class DashboardSummary(BaseModel):
    total_active: int
    overdue: int
    due_soon_48h: int
    blocked: int
    completed_this_week: int
    by_status: dict[str, int]
    by_category: dict[str, int]
    by_user: list[DashboardUserWorkload]
    urgent_tasks: list[TaskOut]
