import type {
  ActorRole,
  ExtractedDataMap,
  JsonObject,
  JsonValue,
  MockScenario,
  ProcessingMode,
  ProviderType,
  QueueLane,
} from "./common";
import type {
  DocumentTypeVersionDto,
  OutputDestinationConfigDto,
} from "./document-types";

export const DOCUMENT_REVIEW_STATUSES = [
  "PENDING_EXTRACTION",
  "NEEDS_REVIEW",
  "APPROVED",
] as const;
export type DocumentReviewStatus = (typeof DOCUMENT_REVIEW_STATUSES)[number];

export const JOB_STATUSES = [
  "QUEUED",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_PROGRESS_STAGES = [
  "QUEUED",
  "OCR_RUNNING",
  "LLM_BOOTING",
  "LLM_RUNNING",
  "PARSING",
  "VALIDATING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;
export type JobProgressStage = (typeof JOB_PROGRESS_STAGES)[number];

export const RUN_STATUSES = ["EXTRACTED", "PARSE_ERROR"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const REVISION_KINDS = [
  "DRAFT",
  "COMPARE_RESOLVED",
  "APPROVED",
] as const;
export type RevisionKind = (typeof REVISION_KINDS)[number];

export type ExportStatus = "NOT_EXPORTED" | "UP_TO_DATE" | "STALE";
export type DbSyncStatus = "NOT_ENABLED" | "PENDING" | "SYNCED" | "OUT_OF_SYNC";

export interface JobModelSnapshotDto {
  ocrModel: string | null;
  llmModel: string | null;
  visionModel: string | null;
}

export interface QueueJobDto {
  jobId: string;
  queueSeq: number;
  workspaceId: string;
  documentId: string;
  documentFileName?: string;
  documentTypeName?: string;
  queueLane: QueueLane;
  providerType: ProviderType;
  processingMode: ProcessingMode;
  modelSnapshot: JobModelSnapshotDto;
  status: JobStatus;
  cancelRequested: boolean;
  progressStage: JobProgressStage | null;
  currentPage: number;
  totalPages: number;
  queuePosition: number | null;
  elapsedMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  attemptNumber: number;
  parentJobId: string | null;
  requestedByActor: string;
  requestedByRole: ActorRole;
  enqueuedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ValidationIssueDto {
  fieldKey: string;
  path: string;
  code: "REQUIRED" | "INVALID_TYPE" | "INVALID_DATE" | "PARSE_ERROR";
  message: string;
}

export interface ValidationSummaryDto {
  isValid: boolean;
  errors: ValidationIssueDto[];
}

export interface ExtractionRunSummaryDto {
  runId: string;
  jobId: string;
  documentId: string;
  documentTypeVersionId: string;
  runNumber: number;
  providerType: ProviderType;
  processingMode: ProcessingMode;
  ocrModel: string | null;
  llmOrVisionModel: string | null;
  runStatus: RunStatus;
  ocrDurationMs: number | null;
  llmDurationMs: number | null;
  totalDurationMs: number;
  validationIssueCount: number;
  createdAt: string;
}

export interface ExtractionRunDetailDto extends ExtractionRunSummaryDto {
  rawOcrText: string | null;
  rawModelOutput: string | null;
  extractedData: ExtractedDataMap | null;
  parseErrorMessage: string | null;
  validationIssues: ValidationIssueDto[];
  promptTokens: number | null;
  completionTokens: number | null;
}

export interface FieldProvenanceEntry {
  source: "LEFT" | "RIGHT" | "MANUAL";
  runId?: string;
}

export type FieldProvenanceMap = Record<string, FieldProvenanceEntry>;

export interface DocumentRevisionSummaryDto {
  revisionId: string;
  documentId: string;
  revisionNumber: number;
  revisionKind: RevisionKind;
  sourceRunId: string | null;
  compareLeftRunId: string | null;
  compareRightRunId: string | null;
  isValid: boolean;
  createdByActor: string;
  createdByRole: ActorRole;
  createdAt: string;
}

export interface DocumentRevisionDto extends DocumentRevisionSummaryDto {
  documentTypeVersionId: string;
  fieldProvenance: FieldProvenanceMap | null;
  data: ExtractedDataMap;
  validationErrors: ValidationIssueDto[];
}

export interface DynamicJsonRecordDto {
  recordId: string;
  workspaceId: string;
  documentId: string;
  documentFileName?: string;
  documentTypeId: string;
  documentTypeName?: string;
  documentTypeVersionId: string;
  approvedRevisionId: string;
  sourceRunId: string | null;
  commitVersion: number;
  payload: ExtractedDataMap;
  committedByActor: string;
  committedAt: string;
  updatedAt: string;
}

export interface ExcelExportArtifactDto {
  exportId: string;
  workspaceId: string;
  documentId: string;
  documentTypeVersionId: string;
  excelTemplateId: string;
  approvedRevisionId: string;
  revisionNumber: number;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  isStale: boolean;
  downloadUrl: string;
  createdByActor: string;
  createdAt: string;
}

export interface DocumentListItemDto {
  documentId: string;
  workspaceId: string;
  documentTypeId: string;
  documentTypeVersionId: string;
  documentTypeName: string;
  originalFileName: string;
  contentType: "application/pdf" | "image/jpeg" | "image/png";
  fileSizeBytes: number;
  pageCount: number;
  reviewStatus: DocumentReviewStatus;
  latestJob: QueueJobDto | null;
  runCount: number;
  dbSyncStatus: DbSyncStatus;
  exportStatus: ExportStatus;
  hasUnapprovedDraft: boolean;
  createdByActor: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentCoreDto {
  documentId: string;
  workspaceId: string;
  documentTypeId: string;
  documentTypeName: string;
  documentTypeVersionId: string;
  originalFileName: string;
  contentType: "application/pdf" | "image/jpeg" | "image/png";
  fileSizeBytes: number;
  sha256: string;
  pageCount: number;
  reviewStatus: DocumentReviewStatus;
  currentRevisionId: string | null;
  latestApprovedRevisionId: string | null;
  hasUnapprovedDraft: boolean;
  rowVersion: string;
  createdByActor: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDetailDto {
  document: DocumentCoreDto;
  documentTypeVersion: DocumentTypeVersionDto;
  destination: OutputDestinationConfigDto;
  latestJob: QueueJobDto | null;
  activeJobs: QueueJobDto[];
  runsSummary: ExtractionRunSummaryDto[];
  currentRevision: DocumentRevisionDto | null;
  latestApprovedRevision: DocumentRevisionDto | null;
  dbCommit: DynamicJsonRecordDto | null;
  latestExport: ExcelExportArtifactDto | null;
  exportStatus: ExportStatus;
}

export interface ListDocumentsQuery {
  documentTypeId?: string;
  reviewStatus?: DocumentReviewStatus;
  jobStatus?: JobStatus;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface UploadDocumentRequest {
  file: File;
  documentTypeId: string;
  processingMode?: ProcessingMode;
  providerType?: ProviderType;
  mockScenario?: MockScenario;
}

export interface UploadDocumentResponse {
  document: DocumentCoreDto;
  job: QueueJobDto;
}

export interface ListJobsQuery {
  lane?: QueueLane;
  status?: JobStatus;
  documentId?: string;
}

export interface TriggerRunRequest {
  providerType: ProviderType;
  processingMode: ProcessingMode;
  mockScenario?: MockScenario;
  mockLatencyMs?: number;
}

export interface TriggerRunResponse {
  job: QueueJobDto;
}

export interface CancelJobResponse {
  jobId: string;
  status: JobStatus;
  cancelRequested: boolean;
}

export interface RetryJobRequest {
  providerType?: ProviderType;
  processingMode?: ProcessingMode;
}

export interface RetryJobResponse {
  job: QueueJobDto;
}

export interface CompareFieldDiffDto {
  fieldKey: string;
  label: string;
  dataType: string;
  leftValue: JsonValue;
  rightValue: JsonValue;
  isDifferent: boolean;
}

export interface CompareLineItemDiffDto {
  arrayFieldKey: string;
  rowIndex: number;
  leftRow: JsonObject | null;
  rightRow: JsonObject | null;
  isDifferent: boolean;
}

export interface CompareRunsResponse {
  leftRun: ExtractionRunDetailDto;
  rightRun: ExtractionRunDetailDto;
  fieldDiffs: CompareFieldDiffDto[];
  lineItemDiffs: CompareLineItemDiffDto[];
}

export type CompareResolveStrategy =
  | "PROMOTE_LEFT"
  | "PROMOTE_RIGHT"
  | "FIELD_PICK";

export interface ResolveCompareRequest {
  leftRunId: string;
  rightRunId: string;
  strategy: CompareResolveStrategy;
  resolvedData: ExtractedDataMap;
  fieldProvenance: FieldProvenanceMap;
  rowVersion: string;
}

export interface ResolveCompareResponse {
  revision: DocumentRevisionDto;
  validation: ValidationSummaryDto;
  rowVersion: string;
}

export interface SaveDraftRequest {
  data: ExtractedDataMap;
  baseRevisionId?: string | null;
  rowVersion: string;
}

export interface SaveDraftResponse {
  revision: DocumentRevisionDto;
  validation: ValidationSummaryDto;
  rowVersion: string;
}

export interface ApproveDocumentRequest {
  data: ExtractedDataMap;
  sourceRunId?: string | null;
  rowVersion: string;
  commitDbIfEnabled?: boolean;
}

export interface ApproveDocumentResponse {
  document: DocumentCoreDto;
  approvedRevision: DocumentRevisionDto;
  dbCommit: DynamicJsonRecordDto | null;
  exportStatus: ExportStatus;
}

export interface CommitDbResponse {
  recordId: string;
  commitVersion: number;
  approvedRevisionId: string;
  alreadyUpToDate: boolean;
}

export interface ListDynamicRecordsQuery {
  documentTypeId?: string;
  documentId?: string;
  page?: number;
  pageSize?: number;
}

export type JobStreamEvent =
  | { event: "job.queued"; data: QueueJobDto }
  | { event: "job.started"; data: QueueJobDto }
  | { event: "job.progress"; data: QueueJobDto }
  | { event: "job.completed"; data: QueueJobDto }
  | { event: "job.failed"; data: QueueJobDto }
  | { event: "job.cancelled"; data: QueueJobDto }
  | {
      event: "queue.positions_updated";
      data: {
        lane: QueueLane;
        positions: Array<{ jobId: string; queuePosition: number }>;
      };
    };
