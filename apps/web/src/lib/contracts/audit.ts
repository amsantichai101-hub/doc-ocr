import type { AuditActorRole, JsonObject } from "./common";

export const AUDIT_EVENT_TYPES = [
  "document_uploaded",
  "job_queued",
  "job_started",
  "job_completed",
  "job_failed",
  "job_cancelled",
  "field_edited",
  "compare_opened",
  "compare_resolved",
  "document_approved",
  "json_db_saved",
  "excel_exported",
  "provider_switched",
  "document_type_created",
  "document_type_updated",
  "document_type_archived",
  "destination_updated",
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

export interface AuditEventDto {
  auditEventId: number;
  workspaceId: string;
  documentId: string | null;
  entityType: string;
  entityId: string;
  eventType: AuditEventType | string;
  actorId: string;
  actorRole: AuditActorRole;
  correlationId: string | null;
  payload: JsonObject | null;
  createdAt: string;
}

export interface ListAuditEventsQuery {
  documentId?: string;
  eventType?: AuditEventType | string;
  page?: number;
  pageSize?: number;
}
