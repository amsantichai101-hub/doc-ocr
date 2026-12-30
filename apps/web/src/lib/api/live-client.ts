import {
  DocOcrApiError,
  SYSTEM_LIMITS,
  type ActorContext,
  type ApproveDocumentRequest,
  type ApproveDocumentResponse,
  type AuditEventDto,
  type CancelJobResponse,
  type CommitDbResponse,
  type CompareRunsResponse,
  type CreateDocumentTypeRequest,
  type CreateWorkspaceRequest,
  type DocumentDetailDto,
  type DocumentListItemDto,
  type DocumentRevisionDto,
  type DocumentTypeDetailDto,
  type DocumentTypeStatus,
  type DocumentTypeSummaryDto,
  type DynamicJsonRecordDto,
  type ExcelExportArtifactDto,
  type ExcelTemplateDto,
  type ExtractionRunDetailDto,
  type ExtractionRunSummaryDto,
  type HealthResponse,
  type IdempotencyOptions,
  type JobStreamEvent,
  type ListAuditEventsQuery,
  type ListDocumentsQuery,
  type ListDynamicRecordsQuery,
  type ListJobsQuery,
  type OutputDestinationConfigDto,
  type PaginatedResponse,
  type ProblemDetails,
  type QueueJobDto,
  type ResolveCompareRequest,
  type ResolveCompareResponse,
  type RetryJobRequest,
  type RetryJobResponse,
  type SaveDraftRequest,
  type SaveDraftResponse,
  type TestProviderConfigRequest,
  type TestProviderConfigResponse,
  type TriggerRunRequest,
  type TriggerRunResponse,
  type UpdateDestinationRequest,
  type UpdateDocumentTypeRequest,
  type UpdateWorkspaceProviderConfigRequest,
  type UploadDocumentRequest,
  type UploadDocumentResponse,
  type WorkspaceDto,
  type WorkspaceProviderConfigDto,
} from "@/lib/contracts";
import type {
  DocOcrApiClient,
  DownloadedFile,
  JobStreamSubscriptionOptions,
  UnsubscribeFn,
} from "./client";
import { consumeSseStream } from "./sse-parser";

function buildQueryString(
  params: Record<string, string | number | undefined>
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

function buildActorHeaders(
  ctx: ActorContext,
  options?: IdempotencyOptions,
  extra?: Record<string, string>
): Headers {
  const headers = new Headers(extra);
  headers.set("X-Workspace-Id", ctx.workspaceId);
  headers.set("X-Actor-Role", ctx.actorRole);
  headers.set("X-Actor-Id", ctx.actorId);
  if (ctx.correlationId) {
    headers.set("X-Correlation-Id", ctx.correlationId);
  }
  if (options?.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }
  return headers;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function parseProblemDetails(response: Response): Promise<ProblemDetails> {
  try {
    const raw: unknown = await response.json();
    if (isRecord(raw) && typeof raw.title === "string") {
      return {
        type:
          typeof raw.type === "string"
            ? raw.type
            : "https://doc-ocr.local/errors/unknown",
        title: raw.title,
        status: typeof raw.status === "number" ? raw.status : response.status,
        detail: typeof raw.detail === "string" ? raw.detail : response.statusText,
        instance: typeof raw.instance === "string" ? raw.instance : undefined,
        errorCode:
          typeof raw.errorCode === "string"
            ? raw.errorCode
            : "VALIDATION_FAILED",
        correlationId:
          typeof raw.correlationId === "string" ? raw.correlationId : undefined,
        errors: isRecord(raw.errors)
          ? (raw.errors as Record<string, string[]>)
          : undefined,
      };
    }
  } catch {
    // Fallback below if body is non-JSON
  }

  return {
    type: "https://doc-ocr.local/errors/http-error",
    title: response.statusText || "Request failed",
    status: response.status,
    detail: `HTTP ${response.status} ${response.statusText}`,
    errorCode: response.status === 403 ? "FORBIDDEN_ROLE" : "VALIDATION_FAILED",
  };
}

function parseFilenameFromContentDisposition(
  headerValue: string | null,
  fallback: string
): string {
  if (!headerValue) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }
  const simpleMatch = /filename="?([^";]+)"?/i.exec(headerValue);
  return simpleMatch?.[1] ?? fallback;
}

function mapJobStatusToEvent(job: QueueJobDto): JobStreamEvent {
  switch (job.status) {
    case "QUEUED":
      return { event: "job.queued", data: job };
    case "PROCESSING":
      return { event: "job.progress", data: job };
    case "COMPLETED":
      return { event: "job.completed", data: job };
    case "FAILED":
      return { event: "job.failed", data: job };
    case "CANCELLED":
      return { event: "job.cancelled", data: job };
    default: {
      const _exhaustive: never = job.status;
      return _exhaustive;
    }
  }
}

export class LiveDocOcrApiClient implements DocOcrApiClient {
  public readonly mode = "live" as const;
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  private async requestJson<T>(
    path: string,
    init: RequestInit
  ): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      cache: "no-store",
    });

    if (!response.ok) {
      throw new DocOcrApiError(await parseProblemDetails(response));
    }

    return (await response.json()) as T;
  }

  public async getHealth(): Promise<HealthResponse> {
    return this.requestJson<HealthResponse>("/health", { method: "GET" });
  }

  public async listWorkspaces(): Promise<WorkspaceDto[]> {
    return this.requestJson<WorkspaceDto[]>("/workspaces", { method: "GET" });
  }

  public async createWorkspace(
    ctx: ActorContext,
    req: CreateWorkspaceRequest
  ): Promise<WorkspaceDto> {
    return this.requestJson<WorkspaceDto>("/workspaces", {
      method: "POST",
      headers: buildActorHeaders(ctx, undefined, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(req),
    });
  }

  public async getProviderConfig(
    ctx: ActorContext,
    workspaceId?: string
  ): Promise<WorkspaceProviderConfigDto> {
    const wsId = workspaceId ?? ctx.workspaceId;
    return this.requestJson<WorkspaceProviderConfigDto>(
      `/workspaces/${encodeURIComponent(wsId)}/provider-config`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async updateProviderConfig(
    ctx: ActorContext,
    req: UpdateWorkspaceProviderConfigRequest,
    workspaceId?: string
  ): Promise<WorkspaceProviderConfigDto> {
    const wsId = workspaceId ?? ctx.workspaceId;
    return this.requestJson<WorkspaceProviderConfigDto>(
      `/workspaces/${encodeURIComponent(wsId)}/provider-config`,
      {
        method: "PUT",
        headers: buildActorHeaders(ctx, undefined, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req),
      }
    );
  }

  public async testProviderConfig(
    ctx: ActorContext,
    req?: TestProviderConfigRequest,
    workspaceId?: string
  ): Promise<TestProviderConfigResponse> {
    const wsId = workspaceId ?? ctx.workspaceId;
    return this.requestJson<TestProviderConfigResponse>(
      `/workspaces/${encodeURIComponent(wsId)}/provider-config/test`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx, undefined, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req ?? {}),
      }
    );
  }

  public async listDocumentTypes(
    ctx: ActorContext,
    status?: DocumentTypeStatus
  ): Promise<DocumentTypeSummaryDto[]> {
    const qs = buildQueryString({ status });
    return this.requestJson<DocumentTypeSummaryDto[]>(`/document-types${qs}`, {
      method: "GET",
      headers: buildActorHeaders(ctx),
    });
  }

  public async createDocumentType(
    ctx: ActorContext,
    req: CreateDocumentTypeRequest
  ): Promise<DocumentTypeDetailDto> {
    return this.requestJson<DocumentTypeDetailDto>("/document-types", {
      method: "POST",
      headers: buildActorHeaders(ctx, undefined, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(req),
    });
  }

  public async getDocumentType(
    ctx: ActorContext,
    documentTypeId: string
  ): Promise<DocumentTypeDetailDto> {
    return this.requestJson<DocumentTypeDetailDto>(
      `/document-types/${encodeURIComponent(documentTypeId)}`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async updateDocumentType(
    ctx: ActorContext,
    documentTypeId: string,
    req: UpdateDocumentTypeRequest
  ): Promise<DocumentTypeDetailDto> {
    return this.requestJson<DocumentTypeDetailDto>(
      `/document-types/${encodeURIComponent(documentTypeId)}`,
      {
        method: "PUT",
        headers: buildActorHeaders(ctx, undefined, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req),
      }
    );
  }

  public async archiveDocumentType(
    ctx: ActorContext,
    documentTypeId: string
  ): Promise<DocumentTypeDetailDto> {
    return this.requestJson<DocumentTypeDetailDto>(
      `/document-types/${encodeURIComponent(documentTypeId)}/archive`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async uploadExcelTemplate(
    ctx: ActorContext,
    documentTypeId: string,
    file: File
  ): Promise<ExcelTemplateDto> {
    const formData = new FormData();
    formData.append("file", file);
    return this.requestJson<ExcelTemplateDto>(
      `/document-types/${encodeURIComponent(documentTypeId)}/excel-templates`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx),
        body: formData,
      }
    );
  }

  public async updateDestination(
    ctx: ActorContext,
    documentTypeId: string,
    req: UpdateDestinationRequest
  ): Promise<OutputDestinationConfigDto> {
    return this.requestJson<OutputDestinationConfigDto>(
      `/document-types/${encodeURIComponent(documentTypeId)}/destination`,
      {
        method: "PUT",
        headers: buildActorHeaders(ctx, undefined, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req),
      }
    );
  }

  public async listDocuments(
    ctx: ActorContext,
    query?: ListDocumentsQuery
  ): Promise<PaginatedResponse<DocumentListItemDto>> {
    const qs = buildQueryString({
      documentTypeId: query?.documentTypeId,
      reviewStatus: query?.reviewStatus,
      jobStatus: query?.jobStatus,
      q: query?.q,
      page: query?.page,
      pageSize: query?.pageSize,
    });
    return this.requestJson<PaginatedResponse<DocumentListItemDto>>(
      `/documents${qs}`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async uploadDocument(
    ctx: ActorContext,
    req: UploadDocumentRequest,
    options?: IdempotencyOptions
  ): Promise<UploadDocumentResponse> {
    const formData = new FormData();
    formData.append("file", req.file);
    formData.append("documentTypeId", req.documentTypeId);
    if (req.processingMode) {
      formData.append("processingMode", req.processingMode);
    }
    if (req.providerType) {
      formData.append("providerType", req.providerType);
    }
    if (req.mockScenario) {
      formData.append("mockScenario", req.mockScenario);
    }
    return this.requestJson<UploadDocumentResponse>("/documents", {
      method: "POST",
      headers: buildActorHeaders(ctx, options),
      body: formData,
    });
  }

  public async getDocument(
    ctx: ActorContext,
    documentId: string
  ): Promise<DocumentDetailDto> {
    return this.requestJson<DocumentDetailDto>(
      `/documents/${encodeURIComponent(documentId)}`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async fetchDocumentFile(
    ctx: ActorContext,
    documentId: string
  ): Promise<DownloadedFile> {
    const response = await fetch(
      `${this.baseUrl}/documents/${encodeURIComponent(documentId)}/file`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
        cache: "no-store",
      }
    );
    if (!response.ok) {
      throw new DocOcrApiError(await parseProblemDetails(response));
    }
    const blob = await response.blob();
    return {
      blob,
      fileName: parseFilenameFromContentDisposition(
        response.headers.get("Content-Disposition"),
        `${documentId}.bin`
      ),
      contentType:
        response.headers.get("Content-Type") ??
        blob.type ??
        "application/octet-stream",
    };
  }

  public async listJobs(
    ctx: ActorContext,
    query?: ListJobsQuery
  ): Promise<QueueJobDto[]> {
    const qs = buildQueryString({
      lane: query?.lane,
      status: query?.status,
      documentId: query?.documentId,
    });
    return this.requestJson<QueueJobDto[]>(`/jobs${qs}`, {
      method: "GET",
      headers: buildActorHeaders(ctx),
    });
  }

  public async getJob(ctx: ActorContext, jobId: string): Promise<QueueJobDto> {
    return this.requestJson<QueueJobDto>(`/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
      headers: buildActorHeaders(ctx),
    });
  }

  public subscribeJobStream(
    ctx: ActorContext,
    options: JobStreamSubscriptionOptions
  ): UnsubscribeFn {
    const controller = new AbortController();
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const lastSnapshots = new Map<string, string>();

    const stopPolling = (): void => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startPollingFallback = (): void => {
      if (controller.signal.aborted || pollTimer !== null) return;
      options.onTransportChange?.("polling");

      const pollOnce = async (): Promise<void> => {
        if (controller.signal.aborted) return;
        try {
          const jobs = await this.listJobs(ctx, {
            documentId: options.documentId,
          });
          for (const job of jobs) {
            const fingerprint = `${job.status}|${job.progressStage ?? ""}|${job.currentPage}|${job.queuePosition ?? ""}`;
            if (lastSnapshots.get(job.jobId) !== fingerprint) {
              lastSnapshots.set(job.jobId, fingerprint);
              options.onEvent(mapJobStatusToEvent(job));
            }
          }
        } catch (err) {
          options.onError?.(
            err instanceof Error ? err : new Error("Polling fallback failed")
          );
        }
      };

      void pollOnce();
      pollTimer = setInterval(() => {
        void pollOnce();
      }, SYSTEM_LIMITS.SSE_POLLING_FALLBACK_MS);
    };

    const connectSse = async (): Promise<void> => {
      const qs = buildQueryString({ documentId: options.documentId });
      try {
        const response = await fetch(`${this.baseUrl}/jobs/stream${qs}`, {
          method: "GET",
          headers: buildActorHeaders(ctx, undefined, {
            Accept: "text/event-stream",
          }),
          signal: controller.signal,
          cache: "no-store",
        });

        if (!response.ok || !response.body) {
          throw new Error(`SSE stream unavailable (HTTP ${response.status})`);
        }

        stopPolling();
        options.onTransportChange?.("sse");
        await consumeSseStream(response.body, options.onEvent, controller.signal);

        if (!controller.signal.aborted) {
          startPollingFallback();
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        options.onError?.(
          err instanceof Error ? err : new Error("SSE stream disconnected")
        );
        startPollingFallback();
      }
    };

    void connectSse();

    return () => {
      controller.abort();
      stopPolling();
    };
  }

  public async triggerRun(
    ctx: ActorContext,
    documentId: string,
    req: TriggerRunRequest,
    options?: IdempotencyOptions
  ): Promise<TriggerRunResponse> {
    return this.requestJson<TriggerRunResponse>(
      `/documents/${encodeURIComponent(documentId)}/runs`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx, options, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req),
      }
    );
  }

  public async cancelJob(
    ctx: ActorContext,
    jobId: string
  ): Promise<CancelJobResponse> {
    return this.requestJson<CancelJobResponse>(
      `/jobs/${encodeURIComponent(jobId)}/cancel`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async retryJob(
    ctx: ActorContext,
    jobId: string,
    req?: RetryJobRequest
  ): Promise<RetryJobResponse> {
    return this.requestJson<RetryJobResponse>(
      `/jobs/${encodeURIComponent(jobId)}/retry`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx, undefined, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req ?? {}),
      }
    );
  }

  public async listRuns(
    ctx: ActorContext,
    documentId: string
  ): Promise<ExtractionRunSummaryDto[]> {
    return this.requestJson<ExtractionRunSummaryDto[]>(
      `/documents/${encodeURIComponent(documentId)}/runs`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async getRun(
    ctx: ActorContext,
    documentId: string,
    runId: string
  ): Promise<ExtractionRunDetailDto> {
    return this.requestJson<ExtractionRunDetailDto>(
      `/documents/${encodeURIComponent(documentId)}/runs/${encodeURIComponent(runId)}`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async compareRuns(
    ctx: ActorContext,
    documentId: string,
    leftRunId: string,
    rightRunId: string
  ): Promise<CompareRunsResponse> {
    const qs = buildQueryString({ leftRunId, rightRunId });
    return this.requestJson<CompareRunsResponse>(
      `/documents/${encodeURIComponent(documentId)}/compare${qs}`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async resolveCompare(
    ctx: ActorContext,
    documentId: string,
    req: ResolveCompareRequest
  ): Promise<ResolveCompareResponse> {
    return this.requestJson<ResolveCompareResponse>(
      `/documents/${encodeURIComponent(documentId)}/compare/resolve`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx, undefined, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req),
      }
    );
  }

  public async saveDraft(
    ctx: ActorContext,
    documentId: string,
    req: SaveDraftRequest
  ): Promise<SaveDraftResponse> {
    return this.requestJson<SaveDraftResponse>(
      `/documents/${encodeURIComponent(documentId)}/draft`,
      {
        method: "PUT",
        headers: buildActorHeaders(ctx, undefined, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req),
      }
    );
  }

  public async approveDocument(
    ctx: ActorContext,
    documentId: string,
    req: ApproveDocumentRequest,
    options?: IdempotencyOptions
  ): Promise<ApproveDocumentResponse> {
    return this.requestJson<ApproveDocumentResponse>(
      `/documents/${encodeURIComponent(documentId)}/approve`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx, options, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(req),
      }
    );
  }

  public async commitDb(
    ctx: ActorContext,
    documentId: string,
    options?: IdempotencyOptions
  ): Promise<CommitDbResponse> {
    return this.requestJson<CommitDbResponse>(
      `/documents/${encodeURIComponent(documentId)}/commit-db`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx, options),
      }
    );
  }

  public async listDynamicRecords(
    ctx: ActorContext,
    query?: ListDynamicRecordsQuery
  ): Promise<PaginatedResponse<DynamicJsonRecordDto>> {
    const qs = buildQueryString({
      documentTypeId: query?.documentTypeId,
      documentId: query?.documentId,
      page: query?.page,
      pageSize: query?.pageSize,
    });
    return this.requestJson<PaginatedResponse<DynamicJsonRecordDto>>(
      `/dynamic-records${qs}`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async exportExcel(
    ctx: ActorContext,
    documentId: string,
    options?: IdempotencyOptions
  ): Promise<ExcelExportArtifactDto> {
    return this.requestJson<ExcelExportArtifactDto>(
      `/documents/${encodeURIComponent(documentId)}/exports/excel`,
      {
        method: "POST",
        headers: buildActorHeaders(ctx, options),
      }
    );
  }

  public async listExports(
    ctx: ActorContext,
    documentId: string
  ): Promise<ExcelExportArtifactDto[]> {
    return this.requestJson<ExcelExportArtifactDto[]>(
      `/documents/${encodeURIComponent(documentId)}/exports`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async downloadExport(
    ctx: ActorContext,
    exportId: string
  ): Promise<DownloadedFile> {
    const response = await fetch(
      `${this.baseUrl}/exports/${encodeURIComponent(exportId)}/download`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
        cache: "no-store",
      }
    );
    if (!response.ok) {
      throw new DocOcrApiError(await parseProblemDetails(response));
    }
    const blob = await response.blob();
    return {
      blob,
      fileName: parseFilenameFromContentDisposition(
        response.headers.get("Content-Disposition"),
        `export-${exportId}.xlsx`
      ),
      contentType:
        response.headers.get("Content-Type") ??
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  public async listRevisions(
    ctx: ActorContext,
    documentId: string
  ): Promise<DocumentRevisionDto[]> {
    return this.requestJson<DocumentRevisionDto[]>(
      `/documents/${encodeURIComponent(documentId)}/revisions`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }

  public async listAuditEvents(
    ctx: ActorContext,
    query?: ListAuditEventsQuery
  ): Promise<PaginatedResponse<AuditEventDto>> {
    const qs = buildQueryString({
      documentId: query?.documentId,
      eventType: query?.eventType,
      page: query?.page,
      pageSize: query?.pageSize,
    });
    return this.requestJson<PaginatedResponse<AuditEventDto>>(
      `/audit-events${qs}`,
      {
        method: "GET",
        headers: buildActorHeaders(ctx),
      }
    );
  }
}
