import type {
  ActorContext,
  ApproveDocumentRequest,
  ApproveDocumentResponse,
  AuditEventDto,
  CancelJobResponse,
  CommitDbResponse,
  CompareRunsResponse,
  CreateDocumentTypeRequest,
  CreateWorkspaceRequest,
  DocumentDetailDto,
  DocumentListItemDto,
  DocumentRevisionDto,
  DocumentTypeDetailDto,
  DocumentTypeStatus,
  DocumentTypeSummaryDto,
  DynamicJsonRecordDto,
  ExcelExportArtifactDto,
  ExcelTemplateDto,
  ExtractionRunDetailDto,
  ExtractionRunSummaryDto,
  HealthResponse,
  IdempotencyOptions,
  JobStreamEvent,
  ListAuditEventsQuery,
  ListDocumentsQuery,
  ListDynamicRecordsQuery,
  ListJobsQuery,
  OutputDestinationConfigDto,
  PaginatedResponse,
  QueueJobDto,
  ResolveCompareRequest,
  ResolveCompareResponse,
  RetryJobRequest,
  RetryJobResponse,
  SaveDraftRequest,
  SaveDraftResponse,
  TestProviderConfigRequest,
  TestProviderConfigResponse,
  TriggerRunRequest,
  TriggerRunResponse,
  UpdateDestinationRequest,
  UpdateDocumentTypeRequest,
  UpdateWorkspaceProviderConfigRequest,
  UploadDocumentRequest,
  UploadDocumentResponse,
  WorkspaceDto,
  WorkspaceProviderConfigDto,
} from "@/lib/contracts";

export type ApiMode = "mock" | "live";

export interface JobStreamSubscriptionOptions {
  documentId?: string;
  onEvent: (event: JobStreamEvent) => void;
  onTransportChange?: (transport: "sse" | "polling") => void;
  onError?: (error: Error) => void;
}

export type UnsubscribeFn = () => void;

export interface DownloadedFile {
  blob: Blob;
  fileName: string;
  contentType: string;
}

export interface DocOcrApiClient {
  readonly mode: ApiMode;

  // A. Health & Workspace Provider Config
  getHealth(): Promise<HealthResponse>;
  listWorkspaces(): Promise<WorkspaceDto[]>;
  createWorkspace(
    ctx: ActorContext,
    req: CreateWorkspaceRequest
  ): Promise<WorkspaceDto>;
  getProviderConfig(
    ctx: ActorContext,
    workspaceId?: string
  ): Promise<WorkspaceProviderConfigDto>;
  updateProviderConfig(
    ctx: ActorContext,
    req: UpdateWorkspaceProviderConfigRequest,
    workspaceId?: string
  ): Promise<WorkspaceProviderConfigDto>;
  testProviderConfig(
    ctx: ActorContext,
    req?: TestProviderConfigRequest,
    workspaceId?: string
  ): Promise<TestProviderConfigResponse>;

  // B. Document Types, Schema Versions & Output Destinations
  listDocumentTypes(
    ctx: ActorContext,
    status?: DocumentTypeStatus
  ): Promise<DocumentTypeSummaryDto[]>;
  createDocumentType(
    ctx: ActorContext,
    req: CreateDocumentTypeRequest
  ): Promise<DocumentTypeDetailDto>;
  getDocumentType(
    ctx: ActorContext,
    documentTypeId: string
  ): Promise<DocumentTypeDetailDto>;
  updateDocumentType(
    ctx: ActorContext,
    documentTypeId: string,
    req: UpdateDocumentTypeRequest
  ): Promise<DocumentTypeDetailDto>;
  archiveDocumentType(
    ctx: ActorContext,
    documentTypeId: string
  ): Promise<DocumentTypeDetailDto>;
  uploadExcelTemplate(
    ctx: ActorContext,
    documentTypeId: string,
    file: File
  ): Promise<ExcelTemplateDto>;
  updateDestination(
    ctx: ActorContext,
    documentTypeId: string,
    req: UpdateDestinationRequest
  ): Promise<OutputDestinationConfigDto>;

  // C. Documents, Queue & Real-Time Status (SSE + Polling Fallback)
  listDocuments(
    ctx: ActorContext,
    query?: ListDocumentsQuery
  ): Promise<PaginatedResponse<DocumentListItemDto>>;
  uploadDocument(
    ctx: ActorContext,
    req: UploadDocumentRequest,
    options?: IdempotencyOptions
  ): Promise<UploadDocumentResponse>;
  getDocument(
    ctx: ActorContext,
    documentId: string
  ): Promise<DocumentDetailDto>;
  fetchDocumentFile(
    ctx: ActorContext,
    documentId: string
  ): Promise<DownloadedFile>;
  listJobs(ctx: ActorContext, query?: ListJobsQuery): Promise<QueueJobDto[]>;
  getJob(ctx: ActorContext, jobId: string): Promise<QueueJobDto>;
  subscribeJobStream(
    ctx: ActorContext,
    options: JobStreamSubscriptionOptions
  ): UnsubscribeFn;
  triggerRun(
    ctx: ActorContext,
    documentId: string,
    req: TriggerRunRequest,
    options?: IdempotencyOptions
  ): Promise<TriggerRunResponse>;
  cancelJob(ctx: ActorContext, jobId: string): Promise<CancelJobResponse>;
  retryJob(
    ctx: ActorContext,
    jobId: string,
    req?: RetryJobRequest
  ): Promise<RetryJobResponse>;

  // D. Review (Mode A), Cross-Run Compare (Mode B), Edit & Approve
  listRuns(
    ctx: ActorContext,
    documentId: string
  ): Promise<ExtractionRunSummaryDto[]>;
  getRun(
    ctx: ActorContext,
    documentId: string,
    runId: string
  ): Promise<ExtractionRunDetailDto>;
  compareRuns(
    ctx: ActorContext,
    documentId: string,
    leftRunId: string,
    rightRunId: string
  ): Promise<CompareRunsResponse>;
  resolveCompare(
    ctx: ActorContext,
    documentId: string,
    req: ResolveCompareRequest
  ): Promise<ResolveCompareResponse>;
  saveDraft(
    ctx: ActorContext,
    documentId: string,
    req: SaveDraftRequest
  ): Promise<SaveDraftResponse>;
  approveDocument(
    ctx: ActorContext,
    documentId: string,
    req: ApproveDocumentRequest,
    options?: IdempotencyOptions
  ): Promise<ApproveDocumentResponse>;

  // E. Dynamic JSON DB & Excel Export
  commitDb(
    ctx: ActorContext,
    documentId: string,
    options?: IdempotencyOptions
  ): Promise<CommitDbResponse>;
  listDynamicRecords(
    ctx: ActorContext,
    query?: ListDynamicRecordsQuery
  ): Promise<PaginatedResponse<DynamicJsonRecordDto>>;
  exportExcel(
    ctx: ActorContext,
    documentId: string,
    options?: IdempotencyOptions
  ): Promise<ExcelExportArtifactDto>;
  listExports(
    ctx: ActorContext,
    documentId: string
  ): Promise<ExcelExportArtifactDto[]>;
  downloadExport(ctx: ActorContext, exportId: string): Promise<DownloadedFile>;

  // F. Revisions & Audit Trail
  listRevisions(
    ctx: ActorContext,
    documentId: string
  ): Promise<DocumentRevisionDto[]>;
  listAuditEvents(
    ctx: ActorContext,
    query?: ListAuditEventsQuery
  ): Promise<PaginatedResponse<AuditEventDto>>;
}
