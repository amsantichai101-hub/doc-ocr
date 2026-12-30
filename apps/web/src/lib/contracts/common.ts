export const ACTOR_ROLES = [
  "WORKSPACE_ADMIN",
  "OPERATOR",
  "VIEWER",
] as const;

export type ActorRole = (typeof ACTOR_ROLES)[number];
export type AuditActorRole = ActorRole | "SYSTEM";

export interface ActorContext {
  workspaceId: string;
  actorId: string;
  actorRole: ActorRole;
  correlationId?: string;
}

export interface RoleDescriptor {
  role: ActorRole;
  defaultActorId: string;
  labelTh: string;
  shortLabel: string;
  descriptionTh: string;
}

export const ROLE_DESCRIPTORS: Record<ActorRole, RoleDescriptor> = {
  WORKSPACE_ADMIN: {
    role: "WORKSPACE_ADMIN",
    defaultActorId: "admin-1",
    labelTh: "Workspace Admin",
    shortLabel: "Admin",
    descriptionTh: "ตั้งค่า Provider, สร้าง/แก้ไข Document Type, อัปโหลด, ตรวจอนุมัติ และยกเลิกทุกคิว",
  },
  OPERATOR: {
    role: "OPERATOR",
    defaultActorId: "operator-1",
    labelTh: "Operator / Reviewer",
    shortLabel: "Operator",
    descriptionTh: "อัปโหลดเอกสาร, สั่งรัน/Re-run, ตรวจเทียบ แก้ไข อนุมัติ และยกเลิกคิวของตนเอง",
  },
  VIEWER: {
    role: "VIEWER",
    defaultActorId: "viewer-1",
    labelTh: "Viewer / Auditor",
    shortLabel: "Viewer",
    descriptionTh: "อ่านข้อมูลอย่างเดียว ดู Audit Trail และดาวน์โหลดไฟล์ Excel ที่อนุมัติแล้ว",
  },
};

export const PROVIDER_TYPES = [
  "LOCAL_CPU",
  "MOCK_FOUNDRY",
  "AZURE_AI_FOUNDRY",
] as const;

export type ProviderType = (typeof PROVIDER_TYPES)[number];

export const PROCESSING_MODES = ["OCR", "VISION"] as const;
export type ProcessingMode = (typeof PROCESSING_MODES)[number];

export const QUEUE_LANES = ["LOCAL_CPU", "FOUNDRY"] as const;
export type QueueLane = (typeof QUEUE_LANES)[number];

export const MOCK_SCENARIOS = [
  "SUCCESS",
  "MISSING_REQUIRED",
  "PARSE_ERROR",
  "TIMEOUT",
  "PROVIDER_UNAVAILABLE",
] as const;

export type MockScenario = (typeof MOCK_SCENARIOS)[number];

export const CANONICAL_ERROR_CODES = [
  "VALIDATION_FAILED",
  "FORBIDDEN_ROLE",
  "RESOURCE_NOT_FOUND",
  "CONFLICT_DUPLICATE_NAME",
  "CONCURRENCY_CONFLICT",
  "IDEMPOTENCY_KEY_CONFLICT",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "PROVIDER_MODE_UNSUPPORTED",
  "LOCAL_CPU_PAGE_LIMIT_EXCEEDED",
  "DOCUMENT_TYPE_IN_USE",
  "EXCEL_MAPPING_INVALID",
  "EXCEL_FORMULA_CELL_PROTECTED",
  "APPROVAL_VALIDATION_FAILED",
  "DESTINATION_NOT_ENABLED",
  "DOCUMENT_NOT_APPROVED",
  "JOB_NOT_CANCELLABLE",
] as const;

export type CanonicalErrorCode = (typeof CANONICAL_ERROR_CODES)[number];

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  errorCode: CanonicalErrorCode | string;
  correlationId?: string;
  errors?: Record<string, string[]>;
}

export class DocOcrApiError extends Error {
  public readonly status: number;
  public readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail || problem.title);
    this.name = "DocOcrApiError";
    this.status = problem.status;
    this.problem = problem;
  }
}

export function isDocOcrApiError(error: unknown): error is DocOcrApiError {
  return error instanceof DocOcrApiError;
}

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export interface JsonObject {
  [key: string]: JsonValue;
}

export type ExtractedLineItem = Record<string, JsonPrimitive>;
export type ExtractedFieldValue = JsonPrimitive | ExtractedLineItem[];
export type ExtractedDataMap = Record<string, ExtractedFieldValue>;

export interface IdempotencyOptions {
  idempotencyKey?: string;
}

export const SYSTEM_LIMITS = {
  MAX_DOCUMENT_SIZE_BYTES: 20 * 1024 * 1024, // 20 MB (BR-11)
  MAX_EXCEL_TEMPLATE_SIZE_BYTES: 10 * 1024 * 1024, // 10 MB (BR-07)
  LOCAL_CPU_MAX_PAGES: 5, // BR-11
  FOUNDRY_MAX_PAGES: 50,
  SSE_POLLING_FALLBACK_MS: 4000,
} as const;
