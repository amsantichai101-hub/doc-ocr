import type {
  DbSyncStatus,
  DocumentReviewStatus,
  ExportStatus,
  JobProgressStage,
  JobStatus,
  JsonValue,
  ProviderType,
  RevisionKind,
} from "@/lib/contracts";
import type { DownloadedFile } from "@/lib/api";

export type BadgeTone =
  | "default"
  | "solid"
  | "secondary"
  | "outline"
  | "success"
  | "warning"
  | "danger"
  | "info";

export function formatDateTimeTh(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("th-TH", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || ms < 0) return "-";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)} วินาที`;
  const mins = Math.floor(totalSec / 60);
  const remSec = Math.round(totalSec % 60);
  return `${mins} นาที ${remSec} วินาที`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function providerLabel(provider: ProviderType): string {
  switch (provider) {
    case "LOCAL_CPU":
      return "Local CPU";
    case "MOCK_FOUNDRY":
      return "Mock Foundry";
    case "AZURE_AI_FOUNDRY":
      return "Azure AI Foundry";
    default: {
      const _exhaustive: never = provider;
      return _exhaustive;
    }
  }
}

export function providerBadgeTone(provider: ProviderType): BadgeTone {
  switch (provider) {
    case "LOCAL_CPU":
      return "default";
    case "MOCK_FOUNDRY":
      return "info";
    case "AZURE_AI_FOUNDRY":
      return "success";
    default: {
      const _exhaustive: never = provider;
      return _exhaustive;
    }
  }
}

export function reviewStatusMeta(status: DocumentReviewStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case "PENDING_EXTRACTION":
      return { label: "รอการสกัดข้อมูล", tone: "secondary" };
    case "NEEDS_REVIEW":
      return { label: "รอตรวจและแก้ไข", tone: "warning" };
    case "APPROVED":
      return { label: "อนุมัติแล้ว", tone: "success" };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function jobStatusMeta(status: JobStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case "QUEUED":
      return { label: "รอคิว", tone: "warning" };
    case "PROCESSING":
      return { label: "กำลังประมวลผล", tone: "default" };
    case "COMPLETED":
      return { label: "เสร็จสิ้น", tone: "success" };
    case "FAILED":
      return { label: "ล้มเหลว", tone: "danger" };
    case "CANCELLED":
      return { label: "ยกเลิกแล้ว", tone: "secondary" };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function progressStageLabel(stage: JobProgressStage | null): string {
  switch (stage) {
    case "QUEUED":
      return "รอคิว FIFO";
    case "OCR_RUNNING":
      return "Stage 1: OpenThaiOCR กำลังอ่านข้อความ";
    case "LLM_BOOTING":
      return "กำลังเปิด llama-server (On-Demand)";
    case "LLM_RUNNING":
      return "Stage 2: LLM กำลังสกัดโครงสร้าง JSON";
    case "PARSING":
      return "กำลังตรวจโครงสร้าง JSON";
    case "VALIDATING":
      return "กำลังตรวจสอบ Schema";
    case "COMPLETED":
      return "สกัดข้อมูลเสร็จสิ้น";
    case "FAILED":
      return "เกิดข้อผิดพลาด";
    case "CANCELLED":
      return "ยกเลิกงานแล้ว";
    case null:
      return "-";
    default: {
      const _exhaustive: never = stage;
      return _exhaustive;
    }
  }
}

export function exportStatusMeta(status: ExportStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case "NOT_EXPORTED":
      return { label: "ยังไม่ Export", tone: "secondary" };
    case "UP_TO_DATE":
      return { label: "Excel ล่าสุด", tone: "success" };
    case "STALE":
      return { label: "Excel ล้าสมัย", tone: "warning" };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function dbSyncStatusMeta(status: DbSyncStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case "NOT_ENABLED":
      return { label: "ปิด DB", tone: "secondary" };
    case "PENDING":
      return { label: "รอลง DB", tone: "secondary" };
    case "SYNCED":
      return { label: "บันทึก DB แล้ว", tone: "success" };
    case "OUT_OF_SYNC":
      return { label: "DB ยังไม่ล่าสุด", tone: "warning" };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function revisionKindMeta(kind: RevisionKind): {
  label: string;
  tone: BadgeTone;
} {
  switch (kind) {
    case "DRAFT":
      return { label: "Draft", tone: "secondary" };
    case "COMPARE_RESOLVED":
      return { label: "Compare Resolved", tone: "info" };
    case "APPROVED":
      return { label: "Approved", tone: "success" };
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function auditEventMeta(eventType: string): {
  label: string;
  tone: BadgeTone;
} {
  switch (eventType) {
    case "document_uploaded":
      return { label: "อัปโหลดเอกสาร", tone: "default" };
    case "job_queued":
      return { label: "เข้าคิวประมวลผล", tone: "secondary" };
    case "job_started":
      return { label: "เริ่มประมวลผล", tone: "default" };
    case "job_completed":
      return { label: "สกัดข้อมูลเสร็จ", tone: "success" };
    case "job_failed":
      return { label: "ประมวลผลล้มเหลว", tone: "danger" };
    case "job_cancelled":
      return { label: "ยกเลิกคิวงาน", tone: "secondary" };
    case "field_edited":
      return { label: "แก้ไขค่าฟิลด์", tone: "warning" };
    case "compare_opened":
      return { label: "เปิดหน้าเทียบผล", tone: "info" };
    case "compare_resolved":
      return { label: "ยืนยันผลเทียบ (Compare)", tone: "info" };
    case "document_approved":
      return { label: "อนุมัติเอกสาร", tone: "success" };
    case "json_db_saved":
      return { label: "บันทึก Dynamic JSON DB", tone: "success" };
    case "excel_exported":
      return { label: "ส่งออก Excel (.xlsx)", tone: "success" };
    case "provider_switched":
      return { label: "สลับการตั้งค่า Provider", tone: "info" };
    case "document_type_created":
      return { label: "สร้างประเภทเอกสาร", tone: "default" };
    case "document_type_updated":
      return { label: "อัปเดตประเภทเอกสาร", tone: "warning" };
    case "document_type_archived":
      return { label: "Archive ประเภทเอกสาร", tone: "secondary" };
    case "destination_updated":
      return { label: "อัปเดตปลายทาง/Excel Mapping", tone: "info" };
    default:
      return { label: eventType, tone: "secondary" };
  }
}

export function formatJsonValueDisplay(value: JsonValue | undefined): string {
  if (value === null || value === undefined || value === "") return "— (ว่าง)";
  if (typeof value === "boolean") return value ? "ใช่ (true)" : "ไม่ใช่ (false)";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function triggerBlobDownload(file: DownloadedFile): void {
  const url = URL.createObjectURL(file.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
