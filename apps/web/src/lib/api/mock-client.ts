import {
  DocOcrApiError,
  SCHEMA_PATTERNS,
  SYSTEM_LIMITS,
  type ActorContext,
  type ActorRole,
  type ApproveDocumentRequest,
  type ApproveDocumentResponse,
  type AuditEventDto,
  type AuditEventType,
  type CancelJobResponse,
  type CanonicalErrorCode,
  type CommitDbResponse,
  type CompareRunsResponse,
  type CreateDocumentTypeRequest,
  type CreateWorkspaceRequest,
  type DbSyncStatus,
  type DocumentCoreDto,
  type DocumentDetailDto,
  type DocumentListItemDto,
  type DocumentRevisionDto,
  type DocumentTypeDetailDto,
  type DocumentTypeSchema,
  type DocumentTypeStatus,
  type DocumentTypeSummaryDto,
  type DynamicJsonRecordDto,
  type ExcelExportArtifactDto,
  type ExcelTemplateDto,
  type ExportStatus,
  type ExtractedDataMap,
  type ExtractionRunDetailDto,
  type ExtractionRunSummaryDto,
  type HealthResponse,
  type IdempotencyOptions,
  type JobStreamEvent,
  type JsonObject,
  type ListAuditEventsQuery,
  type ListDocumentsQuery,
  type ListDynamicRecordsQuery,
  type ListJobsQuery,
  type MockScenario,
  type OutputDestinationConfigDto,
  type PaginatedResponse,
  type ProcessingMode,
  type ProviderType,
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
import {
  createInitialMockState,
  DEFAULT_PROVIDER_SETTINGS,
  getProviderCapabilities,
  type MockStoreState,
} from "./mock-seed";
import {
  computeRunDiffs,
  validateExcelMapping,
  validateExtractedData,
} from "./validation";

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nowIso(): string {
  return new Date().toISOString();
}

function nextRowVersion(current: string): string {
  const num = Number.parseInt(current.replace(/^v/, ""), 10);
  return `v${Number.isNaN(num) ? 2 : num + 1}`;
}

function throwProblem(
  status: number,
  errorCode: CanonicalErrorCode,
  title: string,
  detail: string,
  errors?: Record<string, string[]>
): never {
  throw new DocOcrApiError({
    type: `https://doc-ocr.local/errors/${errorCode.toLowerCase().replace(/_/g, "-")}`,
    title,
    status,
    detail,
    errorCode,
    errors,
  });
}

function requireRole(ctx: ActorContext, allowed: readonly ActorRole[]): void {
  if (!allowed.includes(ctx.actorRole)) {
    throwProblem(
      403,
      "FORBIDDEN_ROLE",
      "Insufficient role permissions",
      `บทบาท ${ctx.actorRole} ไม่มีสิทธิ์ดำเนินการนี้`
    );
  }
}

function buildDeterministicMockPayload(
  schema: DocumentTypeSchema,
  providerType: ProviderType,
  mode: ProcessingMode,
  runNumber: number,
  scenario: MockScenario
): ExtractedDataMap {
  const result: ExtractedDataMap = {};
  const tag = `${providerType === "LOCAL_CPU" ? "Local" : "Foundry"}-${mode}-R${runNumber}`;

  for (const field of schema.fields) {
    if (scenario === "MISSING_REQUIRED" && field.required) {
      result[field.fieldKey] = null;
      continue;
    }

    if (field.dataType === "line_items") {
      result[field.fieldKey] = [
        {
          description: `รายการทดสอบ #1 (${tag})`,
          quantity: 2,
          unit_price: 500,
          amount: 1000,
        },
        {
          description: `รายการทดสอบ #2 (${tag})`,
          quantity: 1,
          unit_price: 350,
          amount: 350,
        },
      ];
      continue;
    }

    switch (field.dataType) {
      case "string":
        result[field.fieldKey] =
          field.fieldKey.includes("no") || field.fieldKey.includes("id")
            ? `DOC-2026-${1000 + runNumber}`
            : `${field.label} (${tag})`;
        break;
      case "number":
        result[field.fieldKey] =
          providerType === "LOCAL_CPU" ? 1350 : 1350 + runNumber * 10;
        break;
      case "date":
        result[field.fieldKey] = "2026-12-30";
        break;
      case "boolean":
        result[field.fieldKey] = true;
        break;
      default: {
        const _exhaustive: never = field;
        throw new Error(`Unsupported field: ${String(_exhaustive)}`);
      }
    }
  }

  return result;
}

function createPlaceholderDocumentSvg(doc: DocumentCoreDto): Blob {
  const escapedName = doc.originalFileName
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const isCard = doc.documentTypeName.includes("นามบัตร");
  const isBlur = doc.originalFileName.toLowerCase().includes("blur");

  if (isCard) {
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="840" height="520" viewBox="0 0 840 520">
  <rect width="840" height="520" fill="#F8FAFC"/>
  <rect x="60" y="50" width="720" height="420" rx="16" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
  <rect x="60" y="50" width="720" height="16" rx="8" fill="#1D4ED8"/>
  <rect x="100" y="106" width="54" height="54" rx="12" fill="#EFF6FF" stroke="#BFDBFE" stroke-width="2"/>
  <text x="127" y="141" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="#1D4ED8">TC</text>
  <text x="176" y="130" font-family="sans-serif" font-size="22" font-weight="700" fill="#0F172A">บริษัท ไทยคลาวด์ โซลูชันส์ จำกัด</text>
  <text x="176" y="156" font-family="sans-serif" font-size="14" fill="#64748B">ThaiCloud Solutions Co., Ltd.</text>
  <line x1="100" y1="190" x2="740" y2="190" stroke="#E2E8F0" stroke-width="1.5"/>
  <text x="100" y="246" font-family="sans-serif" font-size="30" font-weight="700" fill="#0F172A">สมชาย ใจดี</text>
  <text x="100" y="280" font-family="sans-serif" font-size="17" font-weight="600" fill="#1D4ED8">วิศวกรซอฟต์แวร์อาวุโส</text>
  <text x="100" y="336" font-family="monospace" font-size="15" fill="#334155">Tel: 081-234-5678</text>
  <text x="100" y="366" font-family="monospace" font-size="15" fill="#334155">Email: somchai@thaicloud.co.th</text>
  <text x="100" y="396" font-family="sans-serif" font-size="14" fill="#475569">123 ถนนรัชดาภิเษก กรุงเทพฯ 10400  |  https://thaicloud.co.th</text>
  <text x="100" y="446" font-family="monospace" font-size="11.5" fill="#94A3B8">MOCK PREVIEW • ${escapedName} • ${doc.pageCount} page(s)</text>
</svg>`;
    return new Blob([svg], { type: "image/svg+xml" });
  }

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1120" viewBox="0 0 840 1120">
  <rect width="840" height="1120" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
  <rect x="44" y="42" width="752" height="108" rx="8" fill="${isBlur ? "#FFF1F2" : "#EFF6FF"}" stroke="${isBlur ? "#FECDD3" : "#BFDBFE"}"/>
  <text x="68" y="84" font-family="sans-serif" font-size="22" font-weight="700" fill="${isBlur ? "#BE123C" : "#1E40AF"}">${isBlur ? "ร้านกาแฟดอยช้าง สาขาอโศก (ภาพสแกนเบลอ)" : "บริษัท สยามออฟฟิศ ซัพพลาย จำกัด"}</text>
  <text x="68" y="112" font-family="monospace" font-size="13" fill="#475569">${isBlur ? "Low-contrast thermal slip • Parse Error Demo" : "TAX ID: 0105561001234 • ใบเสร็จรับเงิน / ใบกำกับภาษีอย่างย่อ"}</text>
  <text x="68" y="134" font-family="monospace" font-size="12" fill="#64748B">File: ${escapedName} • ${doc.pageCount} page(s)</text>

  <rect x="44" y="176" width="356" height="84" rx="6" fill="#F8FAFC" stroke="#E2E8F0"/>
  <text x="62" y="204" font-family="sans-serif" font-size="12" fill="#64748B">เลขที่เอกสาร (receipt_no)</text>
  <text x="62" y="236" font-family="monospace" font-size="20" font-weight="700" fill="#0F172A">${isBlur ? "??-???? (ไม่ชัดเจน)" : "INV-2026-0891"}</text>

  <rect x="440" y="176" width="356" height="84" rx="6" fill="#F8FAFC" stroke="#E2E8F0"/>
  <text x="458" y="204" font-family="sans-serif" font-size="12" fill="#64748B">วันที่ออกเอกสาร (issue_date)</text>
  <text x="458" y="236" font-family="monospace" font-size="20" font-weight="700" fill="#0F172A">${isBlur ? "29/12/2569" : "2026-12-28"}</text>

  <rect x="44" y="290" width="752" height="38" rx="4" fill="#F1F5F9"/>
  <text x="62" y="315" font-family="sans-serif" font-size="13" font-weight="700" fill="#334155">รายการสินค้า / บริการ</text>
  <text x="480" y="315" font-family="sans-serif" font-size="13" font-weight="700" fill="#334155">จำนวน</text>
  <text x="570" y="315" font-family="sans-serif" font-size="13" font-weight="700" fill="#334155">ราคา/หน่วย</text>
  <text x="700" y="315" font-family="sans-serif" font-size="13" font-weight="700" fill="#334155">จำนวนเงิน</text>

  <line x1="44" y1="382" x2="796" y2="382" stroke="#E2E8F0"/>
  <text x="62" y="362" font-family="sans-serif" font-size="14" fill="#0F172A">${isBlur ? "1. อเมริกาโน่เย็น" : "1. กระดาษถ่ายเอกสาร A4 80 แกรม (รีม)"}</text>
  <text x="495" y="362" font-family="monospace" font-size="14" fill="#0F172A">${isBlur ? "1" : "10"}</text>
  <text x="580" y="362" font-family="monospace" font-size="14" fill="#0F172A">${isBlur ? "75.00" : "125.00"}</text>
  <text x="695" y="362" font-family="monospace" font-size="14" fill="#0F172A">${isBlur ? "75.00" : "1,250.00"}</text>

  <line x1="44" y1="436" x2="796" y2="436" stroke="#E2E8F0"/>
  <text x="62" y="416" font-family="sans-serif" font-size="14" fill="#0F172A">${isBlur ? "" : "2. ตลับหมึกพิมพ์เลเซอร์ สีดำ"}</text>
  <text x="495" y="416" font-family="monospace" font-size="14" fill="#0F172A">${isBlur ? "" : "2"}</text>
  <text x="580" y="416" font-family="monospace" font-size="14" fill="#0F172A">${isBlur ? "" : "1,450.00"}</text>
  <text x="695" y="416" font-family="monospace" font-size="14" fill="#0F172A">${isBlur ? "" : "2,900.00"}</text>

  <rect x="440" y="490" width="356" height="164" rx="8" fill="#F8FAFC" stroke="#CBD5E1"/>
  <text x="464" y="528" font-family="sans-serif" font-size="14" fill="#475569">ยอดก่อนภาษี (subtotal)</text>
  <text x="772" y="528" text-anchor="end" font-family="monospace" font-size="15" fill="#0F172A">${isBlur ? "70.09" : "4,150.00"}</text>
  <text x="464" y="564" font-family="sans-serif" font-size="14" fill="#475569">ภาษีมูลค่าเพิ่ม 7% (vat_amount)</text>
  <text x="772" y="564" text-anchor="end" font-family="monospace" font-size="15" fill="#0F172A">${isBlur ? "4.91" : "290.50"}</text>
  <line x1="464" y1="588" x2="772" y2="588" stroke="#CBD5E1"/>
  <text x="464" y="626" font-family="sans-serif" font-size="17" font-weight="700" fill="#0F172A">ยอดรวมสุทธิ (grand_total)</text>
  <text x="772" y="626" text-anchor="end" font-family="monospace" font-size="22" font-weight="700" fill="#047857">${isBlur ? "75.00" : "4,440.50"}</text>

  <rect x="44" y="960" width="752" height="110" rx="8" fill="#F1F5F9" stroke="#CBD5E1"/>
  <text x="68" y="998" font-family="monospace" font-size="13" font-weight="600" fill="#334155">Mock Preview Artifact • Document ID: ${doc.documentId}</text>
  <text x="68" y="1026" font-family="monospace" font-size="12.5" fill="#475569">Review Status: ${doc.reviewStatus} • Type: ${doc.documentTypeName}</text>
  <text x="68" y="1050" font-family="sans-serif" font-size="12.5" fill="#64748B">สลับ NEXT_PUBLIC_API_MODE=live เพื่อโหลดไฟล์ต้นฉบับจริงจาก .NET 10 API</text>
</svg>`;
  return new Blob([svg], { type: "image/svg+xml" });
}

interface StreamSubscriber {
  workspaceId: string;
  documentId?: string;
  onEvent: (event: JobStreamEvent) => void;
}

export class MockDocOcrApiClient implements DocOcrApiClient {
  public readonly mode = "mock" as const;
  private state: MockStoreState;
  private readonly subscribers = new Set<StreamSubscriber>();
  private readonly uploadedFiles = new Map<string, Blob>();
  private readonly activeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    this.state = createInitialMockState();
  }

  public reset(): void {
    for (const timer of this.activeTimers.values()) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();
    this.uploadedFiles.clear();
    this.state = createInitialMockState();
  }

  private emitEvent(workspaceId: string, event: JobStreamEvent): void {
    for (const sub of this.subscribers) {
      if (sub.workspaceId !== workspaceId) continue;
      if (
        sub.documentId &&
        event.event !== "queue.positions_updated" &&
        event.data.documentId !== sub.documentId
      ) {
        continue;
      }
      sub.onEvent(event);
    }
  }

  private appendAudit(
    ctx: ActorContext,
    documentId: string | null,
    entityType: string,
    entityId: string,
    eventType: AuditEventType,
    payload: JsonObject | null
  ): void {
    this.state.auditEvents.unshift({
      auditEventId: this.state.nextAuditEventId++,
      workspaceId: ctx.workspaceId,
      documentId,
      entityType,
      entityId,
      eventType,
      actorId: ctx.actorId,
      actorRole: ctx.actorRole,
      correlationId: ctx.correlationId ?? null,
      payload,
      createdAt: nowIso(),
    });
  }

  private computeExportStatus(doc: DocumentCoreDto): ExportStatus {
    const docExports = this.state.exports
      .filter((e) => e.documentId === doc.documentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const latest = docExports[0];
    if (!latest) return "NOT_EXPORTED";
    if (
      !doc.latestApprovedRevisionId ||
      latest.approvedRevisionId !== doc.latestApprovedRevisionId
    ) {
      return "STALE";
    }
    return "UP_TO_DATE";
  }

  private computeDbSyncStatus(
    doc: DocumentCoreDto,
    enableDynamicJsonDb: boolean
  ): DbSyncStatus {
    if (!enableDynamicJsonDb) return "NOT_ENABLED";
    const record = this.state.dynamicRecords.find(
      (r) => r.documentId === doc.documentId
    );
    if (!record) return "PENDING";
    if (
      doc.latestApprovedRevisionId &&
      record.approvedRevisionId === doc.latestApprovedRevisionId
    ) {
      return "SYNCED";
    }
    return "OUT_OF_SYNC";
  }

  private hydrateQueuePositions(jobs: QueueJobDto[]): QueueJobDto[] {
    const localQueued = this.state.jobs
      .filter((j) => j.queueLane === "LOCAL_CPU" && j.status === "QUEUED")
      .sort((a, b) => a.queueSeq - b.queueSeq);
    const positionMap = new Map<string, number>();
    localQueued.forEach((j, idx) => positionMap.set(j.jobId, idx + 1));

    return jobs.map((j) => ({
      ...j,
      queuePosition: positionMap.get(j.jobId) ?? null,
    }));
  }

  private pumpLocalCpuQueue(workspaceId: string): void {
    const hasProcessing = this.state.jobs.some(
      (j) => j.queueLane === "LOCAL_CPU" && j.status === "PROCESSING"
    );
    if (hasProcessing) return;

    const nextQueued = this.state.jobs
      .filter((j) => j.queueLane === "LOCAL_CPU" && j.status === "QUEUED")
      .sort((a, b) => a.queueSeq - b.queueSeq)[0];
    if (!nextQueued) return;

    this.startMockJobExecution(nextQueued, "SUCCESS", 2200);
    this.broadcastLocalPositions(workspaceId);
  }

  private broadcastLocalPositions(workspaceId: string): void {
    const positions = this.state.jobs
      .filter((j) => j.queueLane === "LOCAL_CPU" && j.status === "QUEUED")
      .sort((a, b) => a.queueSeq - b.queueSeq)
      .map((j, idx) => ({ jobId: j.jobId, queuePosition: idx + 1 }));

    this.emitEvent(workspaceId, {
      event: "queue.positions_updated",
      data: { lane: "LOCAL_CPU", positions },
    });
  }

  private startMockJobExecution(
    job: QueueJobDto,
    scenario: MockScenario,
    latencyMs: number
  ): void {
    const jobCtx: ActorContext = {
      workspaceId: job.workspaceId,
      actorId: job.requestedByActor,
      actorRole: job.requestedByRole,
    };
    job.status = "PROCESSING";
    job.progressStage =
      job.processingMode === "OCR" ? "OCR_RUNNING" : "LLM_RUNNING";
    job.startedAt = nowIso();
    job.currentPage = 1;
    this.appendAudit(
      jobCtx,
      job.documentId,
      "ProcessingQueueItem",
      job.jobId,
      "job_started",
      {
        queueLane: job.queueLane,
        providerType: job.providerType,
        processingMode: job.processingMode,
      }
    );
    this.emitEvent(job.workspaceId, {
      event: "job.started",
      data: structuredClone(job),
    });

    const effectiveLatency =
      job.queueLane === "LOCAL_CPU"
        ? Math.max(2000, Math.min(latencyMs, 3600))
        : Math.max(900, Math.min(latencyMs, 3000));
    const halfDelay = Math.round(effectiveLatency / 2);

    const step1 = setTimeout(() => {
      if (job.status !== "PROCESSING" || job.cancelRequested) return;
      job.progressStage = "LLM_RUNNING";
      job.currentPage = job.totalPages;
      job.elapsedMs = halfDelay;
      this.emitEvent(job.workspaceId, {
        event: "job.progress",
        data: structuredClone(job),
      });

      const step2 = setTimeout(() => {
        this.activeTimers.delete(job.jobId);
        if (job.status !== "PROCESSING") return;
        if (job.cancelRequested) {
          job.status = "CANCELLED";
          job.progressStage = "CANCELLED";
          job.completedAt = nowIso();
          this.appendAudit(
            jobCtx,
            job.documentId,
            "ProcessingQueueItem",
            job.jobId,
            "job_cancelled",
            { previousStatus: "PROCESSING", mode: "best_effort" }
          );
          this.emitEvent(job.workspaceId, {
            event: "job.cancelled",
            data: structuredClone(job),
          });
          if (job.queueLane === "LOCAL_CPU") {
            this.pumpLocalCpuQueue(job.workspaceId);
          }
          return;
        }

        if (scenario === "TIMEOUT" || scenario === "PROVIDER_UNAVAILABLE") {
          job.status = "FAILED";
          job.progressStage = "FAILED";
          job.errorCode =
            scenario === "TIMEOUT" ? "PROVIDER_TIMEOUT" : "PROVIDER_UNAVAILABLE";
          job.errorMessage =
            scenario === "TIMEOUT"
              ? "Mock Foundry simulated timeout"
              : "Mock Foundry simulated provider outage";
          job.completedAt = nowIso();
          job.elapsedMs = effectiveLatency;
          this.appendAudit(
            jobCtx,
            job.documentId,
            "ProcessingQueueItem",
            job.jobId,
            "job_failed",
            {
              errorCode: job.errorCode,
              providerType: job.providerType,
              elapsedMs: job.elapsedMs,
            }
          );
          this.emitEvent(job.workspaceId, {
            event: "job.failed",
            data: structuredClone(job),
          });
          if (job.queueLane === "LOCAL_CPU") {
            this.pumpLocalCpuQueue(job.workspaceId);
          }
          return;
        }

        const doc = this.state.documents.find(
          (d) => d.documentId === job.documentId
        );
        const docType = doc
          ? this.state.documentTypes.find(
              (dt) => dt.documentTypeId === doc.documentTypeId
            )
          : undefined;
        if (!doc || !docType) return;

        const existingRuns = this.state.runs.filter(
          (r) => r.documentId === doc.documentId
        );
        const runNumber = existingRuns.length + 1;
        const isParseError = scenario === "PARSE_ERROR";
        const extractedData = isParseError
          ? null
          : buildDeterministicMockPayload(
              docType.currentVersion.schema,
              job.providerType,
              job.processingMode,
              runNumber,
              scenario
            );
        const validation = extractedData
          ? validateExtractedData(docType.currentVersion.schema, extractedData)
          : {
              isValid: false,
              errors: [
                {
                  fieldKey: "_raw",
                  path: "_raw",
                  code: "PARSE_ERROR" as const,
                  message: "ไม่สามารถแปลง JSON จากโมเดลได้",
                },
              ],
            };

        const run: ExtractionRunDetailDto = {
          runId: generateUuid(),
          jobId: job.jobId,
          documentId: doc.documentId,
          documentTypeVersionId: doc.documentTypeVersionId,
          runNumber,
          providerType: job.providerType,
          processingMode: job.processingMode,
          ocrModel: job.modelSnapshot.ocrModel,
          llmOrVisionModel:
            job.processingMode === "VISION"
              ? job.modelSnapshot.visionModel
              : job.modelSnapshot.llmModel,
          runStatus: isParseError ? "PARSE_ERROR" : "EXTRACTED",
          rawOcrText:
            job.processingMode === "OCR"
              ? `[Mock OCR Text for ${doc.originalFileName} - Run #${runNumber}]`
              : null,
          rawModelOutput: isParseError
            ? '{"broken_json": true, "incomplete":'
            : JSON.stringify(extractedData, null, 2),
          extractedData,
          parseErrorMessage: isParseError
            ? "MOCK_PARSE_ERROR: Simulated malformed JSON output"
            : null,
          validationIssues: validation.errors,
          validationIssueCount: validation.errors.length,
          ocrDurationMs: job.processingMode === "OCR" ? 420 : null,
          llmDurationMs: latencyMs,
          totalDurationMs: latencyMs + (job.processingMode === "OCR" ? 420 : 0),
          promptTokens: 520,
          completionTokens: 185,
          createdAt: nowIso(),
        };

        this.state.runs.push(run);
        if (doc.reviewStatus === "PENDING_EXTRACTION") {
          doc.reviewStatus = "NEEDS_REVIEW";
          doc.updatedAt = nowIso();
        }

        job.status = "COMPLETED";
        job.progressStage = "COMPLETED";
        job.elapsedMs = run.totalDurationMs;
        job.completedAt = nowIso();
        this.appendAudit(
          jobCtx,
          doc.documentId,
          "ExtractionRun",
          run.runId,
          "job_completed",
          {
            runNumber: run.runNumber,
            providerType: run.providerType,
            processingMode: run.processingMode,
            runStatus: run.runStatus,
            totalDurationMs: run.totalDurationMs,
          }
        );
        this.emitEvent(job.workspaceId, {
          event: "job.completed",
          data: structuredClone(job),
        });

        if (job.queueLane === "LOCAL_CPU") {
          this.pumpLocalCpuQueue(job.workspaceId);
        }
      }, halfDelay);

      this.activeTimers.set(job.jobId, step2);
    }, halfDelay);

    this.activeTimers.set(job.jobId, step1);
  }

  // --- A. Health & Workspace Provider Config ---

  public async getHealth(): Promise<HealthResponse> {
    return {
      status: "ok",
      db: { ok: true, latencyMs: 4 },
      localOcr: { ok: true, version: "2.2.1 (mock)" },
      localLlm: { state: "STOPPED", model: "qwen2.5-3b-instruct-q4_k_m" },
    };
  }

  public async listWorkspaces(): Promise<WorkspaceDto[]> {
    return structuredClone(this.state.workspaces);
  }

  public async createWorkspace(
    ctx: ActorContext,
    req: CreateWorkspaceRequest
  ): Promise<WorkspaceDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const slug = req.slug.trim().toLowerCase();
    const name = req.name.trim();
    if (!slug || !name) {
      throwProblem(
        422,
        "VALIDATION_FAILED",
        "Invalid workspace input",
        "กรุณาระบุชื่อและ slug ของ Workspace"
      );
    }
    if (this.state.workspaces.some((w) => w.slug === slug)) {
      throwProblem(
        409,
        "CONFLICT_DUPLICATE_NAME",
        "Duplicate workspace slug",
        `Workspace slug "${slug}" ถูกใช้งานแล้ว`
      );
    }

    const ws: WorkspaceDto = {
      workspaceId: generateUuid(),
      slug,
      name,
      isActive: true,
      createdAt: nowIso(),
    };
    this.state.workspaces.push(ws);
    this.state.providerConfigs[ws.workspaceId] = {
      workspaceId: ws.workspaceId,
      activeProvider: "LOCAL_CPU",
      ocrModel: "openthaiocr-2.2.1",
      llmModel: "qwen2.5-3b-instruct-q4_k_m",
      visionModel: "mock-foundry-vision-v1",
      capabilities: getProviderCapabilities("LOCAL_CPU"),
      settings: structuredClone(DEFAULT_PROVIDER_SETTINGS),
      hasSecretConfigured: false,
      updatedByActor: ctx.actorId,
      updatedAt: nowIso(),
      rowVersion: "v1",
    };
    return structuredClone(ws);
  }

  public async getProviderConfig(
    ctx: ActorContext,
    workspaceId?: string
  ): Promise<WorkspaceProviderConfigDto> {
    const wsId = workspaceId ?? ctx.workspaceId;
    const cfg = this.state.providerConfigs[wsId];
    if (!cfg) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Workspace not found",
        `ไม่พบการตั้งค่า Provider ของ Workspace ${wsId}`
      );
    }
    return structuredClone(cfg);
  }

  public async updateProviderConfig(
    ctx: ActorContext,
    req: UpdateWorkspaceProviderConfigRequest,
    workspaceId?: string
  ): Promise<WorkspaceProviderConfigDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const wsId = workspaceId ?? ctx.workspaceId;
    const existing = this.state.providerConfigs[wsId];
    if (!existing) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Workspace not found",
        `ไม่พบ Workspace ${wsId}`
      );
    }
    if (existing.rowVersion !== req.rowVersion) {
      throwProblem(
        409,
        "CONCURRENCY_CONFLICT",
        "Concurrent update detected",
        "การตั้งค่า Provider ถูกแก้ไขโดยผู้ใช้อื่น กรุณารีเฟรชแล้วลองใหม่"
      );
    }

    const previousProvider = existing.activeProvider;
    const updated: WorkspaceProviderConfigDto = {
      ...existing,
      activeProvider: req.activeProvider,
      ocrModel: req.ocrModel,
      llmModel: req.llmModel,
      visionModel: req.visionModel,
      capabilities: getProviderCapabilities(req.activeProvider),
      settings: structuredClone(req.settings),
      updatedByActor: ctx.actorId,
      updatedAt: nowIso(),
      rowVersion: nextRowVersion(existing.rowVersion),
    };
    this.state.providerConfigs[wsId] = updated;
    this.appendAudit(
      { ...ctx, workspaceId: wsId },
      null,
      "WorkspaceProviderConfig",
      wsId,
      "provider_switched",
      {
        previousProvider,
        activeProvider: updated.activeProvider,
      }
    );
    return structuredClone(updated);
  }

  public async testProviderConfig(
    ctx: ActorContext,
    req?: TestProviderConfigRequest,
    workspaceId?: string
  ): Promise<TestProviderConfigResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const cfg = await this.getProviderConfig(ctx, workspaceId);
    const providerType = req?.providerType ?? cfg.activeProvider;
    const capabilities = getProviderCapabilities(providerType);

    if (providerType === "AZURE_AI_FOUNDRY" && !cfg.settings.azureAiFoundry.endpoint) {
      return {
        providerType,
        reachable: false,
        latencyMs: 12,
        capabilities,
        diagnostics: [
          {
            code: "AZURE_ENDPOINT_MISSING",
            severity: "ERROR",
            message: "ยังไม่ได้ระบุ AZURE_FOUNDRY_ENDPOINT หรือ Secret Ref ในระบบ",
          },
        ],
      };
    }

    return {
      providerType,
      reachable: true,
      latencyMs: providerType === "LOCAL_CPU" ? 38 : 115,
      capabilities,
      diagnostics: [
        {
          code: "MOCK_HEALTH_OK",
          severity: "INFO",
          message:
            providerType === "LOCAL_CPU"
              ? "Mock mode: openthaiocr 2.2.1 (:8001) และ llama-server (:8080/v1, External) พร้อมจำลองการทำงาน"
              : "Mock Foundry Provider พร้อมจำลองทั้งโหมด OCR และ Vision",
        },
      ],
    };
  }

  // --- B. Document Types, Schema Versions & Destinations ---

  public async listDocumentTypes(
    ctx: ActorContext,
    status?: DocumentTypeStatus
  ): Promise<DocumentTypeSummaryDto[]> {
    return this.state.documentTypes
      .filter(
        (dt) =>
          dt.workspaceId === ctx.workspaceId &&
          (status === undefined || dt.status === status)
      )
      .map((dt) => ({
        documentTypeId: dt.documentTypeId,
        workspaceId: dt.workspaceId,
        name: dt.name,
        description: dt.description,
        defaultProcessingMode: dt.defaultProcessingMode,
        status: dt.status,
        currentVersionId: dt.currentVersion.documentTypeVersionId,
        currentVersionNumber: dt.currentVersion.versionNumber,
        fieldCount: dt.currentVersion.fieldCount,
        documentCount: this.state.documents.filter(
          (d) => d.documentTypeId === dt.documentTypeId
        ).length,
        enableDynamicJsonDb: dt.destination.enableDynamicJsonDb,
        enableExcelExport: dt.destination.enableExcelExport,
        updatedAt: dt.updatedAt,
        rowVersion: dt.rowVersion,
      }));
  }

  private validateSchemaDefinition(schema: DocumentTypeSchema): void {
    if (!schema.fields.length) {
      throwProblem(
        422,
        "VALIDATION_FAILED",
        "Schema must have at least one field",
        "กรุณากำหนดฟิลด์ใน Schema อย่างน้อย 1 ฟิลด์"
      );
    }
    const seen = new Set<string>();
    for (const field of schema.fields) {
      if (!SCHEMA_PATTERNS.FIELD_KEY.test(field.fieldKey)) {
        throwProblem(
          422,
          "VALIDATION_FAILED",
          "Invalid fieldKey format",
          `fieldKey "${field.fieldKey}" ต้องขึ้นต้นด้วยตัวอักษรพิมพ์เล็กและใช้ได้เฉพาะ a-z, 0-9, _`
        );
      }
      if (seen.has(field.fieldKey)) {
        throwProblem(
          422,
          "VALIDATION_FAILED",
          "Duplicate fieldKey",
          `fieldKey "${field.fieldKey}" ซ้ำกันใน Schema เดียวกัน (BR-03)`
        );
      }
      seen.add(field.fieldKey);
    }
  }

  public async createDocumentType(
    ctx: ActorContext,
    req: CreateDocumentTypeRequest
  ): Promise<DocumentTypeDetailDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const name = req.name.trim();
    if (!name) {
      throwProblem(
        422,
        "VALIDATION_FAILED",
        "Document type name required",
        "กรุณาระบุชื่อประเภทเอกสาร"
      );
    }
    if (
      this.state.documentTypes.some(
        (dt) =>
          dt.workspaceId === ctx.workspaceId &&
          dt.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      throwProblem(
        409,
        "CONFLICT_DUPLICATE_NAME",
        "Duplicate document type name",
        `มีประเภทเอกสารชื่อ "${name}" อยู่แล้วใน Workspace นี้ (BR-01)`
      );
    }
    if (
      !req.destination.enableDynamicJsonDb &&
      !req.destination.enableExcelExport
    ) {
      throwProblem(
        422,
        "VALIDATION_FAILED",
        "Destination required",
        "ต้องเปิดปลายทางอย่างน้อย 1 แบบ (BR-05)"
      );
    }
    this.validateSchemaDefinition(req.schema);

    const now = nowIso();
    const docTypeId = generateUuid();
    const versionId = generateUuid();
    const detail: DocumentTypeDetailDto = {
      documentTypeId: docTypeId,
      workspaceId: ctx.workspaceId,
      name,
      description: req.description ?? null,
      defaultProcessingMode: req.defaultProcessingMode,
      status: "ACTIVE",
      documentCount: 0,
      currentVersion: {
        documentTypeVersionId: versionId,
        documentTypeId: docTypeId,
        versionNumber: 1,
        schemaHash: generateUuid().replace(/-/g, "").repeat(2),
        fieldCount: req.schema.fields.length,
        schema: structuredClone(req.schema),
        createdByActor: ctx.actorId,
        createdAt: now,
      },
      destination: {
        destinationConfigId: generateUuid(),
        documentTypeVersionId: versionId,
        enableDynamicJsonDb: req.destination.enableDynamicJsonDb,
        enableExcelExport: false,
        excelTemplateId: null,
        excelMapping: null,
        updatedByActor: ctx.actorId,
        updatedAt: now,
      },
      versions: [
        {
          documentTypeVersionId: versionId,
          versionNumber: 1,
          schemaHash: generateUuid().replace(/-/g, "").repeat(2),
          fieldCount: req.schema.fields.length,
          createdByActor: ctx.actorId,
          createdAt: now,
        },
      ],
      excelTemplates: [],
      createdByActor: ctx.actorId,
      createdAt: now,
      updatedAt: now,
      rowVersion: "v1",
    };

    this.state.documentTypes.push(detail);
    this.appendAudit(
      ctx,
      null,
      "DocumentType",
      docTypeId,
      "document_type_created",
      { name, versionNumber: 1 }
    );
    return structuredClone(detail);
  }

  public async getDocumentType(
    ctx: ActorContext,
    documentTypeId: string
  ): Promise<DocumentTypeDetailDto> {
    const dt = this.state.documentTypes.find(
      (item) =>
        item.workspaceId === ctx.workspaceId &&
        item.documentTypeId === documentTypeId
    );
    if (!dt) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document type not found",
        `ไม่พบประเภทเอกสาร ${documentTypeId}`
      );
    }
    return structuredClone({
      ...dt,
      documentCount: this.state.documents.filter(
        (d) => d.documentTypeId === dt.documentTypeId
      ).length,
    });
  }

  public async updateDocumentType(
    ctx: ActorContext,
    documentTypeId: string,
    req: UpdateDocumentTypeRequest
  ): Promise<DocumentTypeDetailDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const dt = this.state.documentTypes.find(
      (item) =>
        item.workspaceId === ctx.workspaceId &&
        item.documentTypeId === documentTypeId
    );
    if (!dt) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document type not found",
        `ไม่พบประเภทเอกสาร ${documentTypeId}`
      );
    }
    if (dt.rowVersion !== req.rowVersion) {
      throwProblem(
        409,
        "CONCURRENCY_CONFLICT",
        "Concurrent update detected",
        "ประเภทเอกสารถูกแก้ไขโดยผู้ใช้อื่น กรุณารีเฟรช"
      );
    }

    const name = req.name.trim();
    if (
      this.state.documentTypes.some(
        (other) =>
          other.workspaceId === ctx.workspaceId &&
          other.documentTypeId !== documentTypeId &&
          other.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      throwProblem(
        409,
        "CONFLICT_DUPLICATE_NAME",
        "Duplicate document type name",
        `ชื่อประเภทเอกสาร "${name}" ถูกใช้แล้ว (BR-01)`
      );
    }

    const now = nowIso();
    dt.name = name;
    dt.description = req.description ?? null;
    dt.defaultProcessingMode = req.defaultProcessingMode;

    if (
      req.schema &&
      JSON.stringify(req.schema) !== JSON.stringify(dt.currentVersion.schema)
    ) {
      this.validateSchemaDefinition(req.schema);
      const nextVersionNum = dt.currentVersion.versionNumber + 1;
      const newVersionId = generateUuid();
      const hash = generateUuid().replace(/-/g, "").repeat(2);
      dt.currentVersion = {
        documentTypeVersionId: newVersionId,
        documentTypeId: dt.documentTypeId,
        versionNumber: nextVersionNum,
        schemaHash: hash,
        fieldCount: req.schema.fields.length,
        schema: structuredClone(req.schema),
        createdByActor: ctx.actorId,
        createdAt: now,
      };
      dt.versions.unshift({
        documentTypeVersionId: newVersionId,
        versionNumber: nextVersionNum,
        schemaHash: hash,
        fieldCount: req.schema.fields.length,
        createdByActor: ctx.actorId,
        createdAt: now,
      });
      dt.destination = {
        ...dt.destination,
        destinationConfigId: generateUuid(),
        documentTypeVersionId: newVersionId,
        updatedByActor: ctx.actorId,
        updatedAt: now,
      };
    }

    dt.updatedAt = now;
    dt.rowVersion = nextRowVersion(dt.rowVersion);
    this.appendAudit(
      ctx,
      null,
      "DocumentType",
      dt.documentTypeId,
      "document_type_updated",
      { name: dt.name, versionNumber: dt.currentVersion.versionNumber }
    );
    return structuredClone(dt);
  }

  public async archiveDocumentType(
    ctx: ActorContext,
    documentTypeId: string
  ): Promise<DocumentTypeDetailDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const dt = this.state.documentTypes.find(
      (item) =>
        item.workspaceId === ctx.workspaceId &&
        item.documentTypeId === documentTypeId
    );
    if (!dt) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document type not found",
        `ไม่พบประเภทเอกสาร ${documentTypeId}`
      );
    }
    dt.status = "ARCHIVED";
    dt.updatedAt = nowIso();
    dt.rowVersion = nextRowVersion(dt.rowVersion);
    this.appendAudit(
      ctx,
      null,
      "DocumentType",
      dt.documentTypeId,
      "document_type_archived",
      { name: dt.name }
    );
    return structuredClone(dt);
  }

  public async uploadExcelTemplate(
    ctx: ActorContext,
    documentTypeId: string,
    file: File
  ): Promise<ExcelTemplateDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const dt = this.state.documentTypes.find(
      (item) =>
        item.workspaceId === ctx.workspaceId &&
        item.documentTypeId === documentTypeId
    );
    if (!dt) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document type not found",
        `ไม่พบประเภทเอกสาร ${documentTypeId}`
      );
    }
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      throwProblem(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Only .xlsx templates are supported",
        "รองรับเฉพาะไฟล์ Excel Template นามสกุล .xlsx เท่านั้น (BR-07)"
      );
    }
    if (file.size > SYSTEM_LIMITS.MAX_EXCEL_TEMPLATE_SIZE_BYTES) {
      throwProblem(
        413,
        "FILE_TOO_LARGE",
        "Excel template exceeds 10 MB",
        "ขนาดไฟล์ Excel Template ต้องไม่เกิน 10 MB (BR-07)"
      );
    }

    const template: ExcelTemplateDto = {
      excelTemplateId: generateUuid(),
      documentTypeId,
      versionNumber: dt.excelTemplates.length + 1,
      fileName: file.name,
      fileSizeBytes: Math.max(file.size, 1),
      sha256: generateUuid().replace(/-/g, "").repeat(2),
      sheets: [
        { name: "Invoice", formulaCells: ["D15", "E20"] },
        { name: "Summary", formulaCells: ["B10"] },
      ],
      uploadedByActor: ctx.actorId,
      uploadedAt: nowIso(),
    };
    dt.excelTemplates.unshift(template);
    return structuredClone(template);
  }

  public async updateDestination(
    ctx: ActorContext,
    documentTypeId: string,
    req: UpdateDestinationRequest
  ): Promise<OutputDestinationConfigDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN"]);
    const dt = this.state.documentTypes.find(
      (item) =>
        item.workspaceId === ctx.workspaceId &&
        item.documentTypeId === documentTypeId
    );
    if (!dt) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document type not found",
        `ไม่พบประเภทเอกสาร ${documentTypeId}`
      );
    }
    if (!req.enableDynamicJsonDb && !req.enableExcelExport) {
      throwProblem(
        422,
        "VALIDATION_FAILED",
        "At least one output destination is required",
        "ต้องเปิดใช้งานปลายทางอย่างน้อย 1 แบบ (BR-05)"
      );
    }
    if (req.enableExcelExport) {
      if (!req.excelTemplateId) {
        throwProblem(
          422,
          "EXCEL_MAPPING_INVALID",
          "Excel template required",
          "เมื่อเปิดส่งออก Excel ต้องผูกไฟล์ Excel Template ก่อน (BR-07)"
        );
      }
      const template = dt.excelTemplates.find(
        (t) => t.excelTemplateId === req.excelTemplateId
      );
      if (!template) {
        throwProblem(
          422,
          "EXCEL_MAPPING_INVALID",
          "Excel template not found",
          "ไม่พบ Excel Template ที่เลือกในประเภทเอกสารนี้"
        );
      }
      if (req.excelMapping) {
        const result = validateExcelMapping(
          dt.currentVersion.schema,
          template.sheets,
          req.excelMapping
        );
        if (!result.isValid) {
          throwProblem(
            422,
            result.errorCode ?? "EXCEL_MAPPING_INVALID",
            "Excel mapping validation failed",
            "การตั้งค่า Excel Mapping ไม่ถูกต้องหรือทับเซลล์สูตร",
            result.errors
          );
        }
      }
    }

    dt.destination = {
      ...dt.destination,
      enableDynamicJsonDb: req.enableDynamicJsonDb,
      enableExcelExport: req.enableExcelExport,
      excelTemplateId: req.enableExcelExport
        ? (req.excelTemplateId ?? null)
        : null,
      excelMapping: req.enableExcelExport
        ? structuredClone(req.excelMapping ?? null)
        : null,
      updatedByActor: ctx.actorId,
      updatedAt: nowIso(),
    };
    this.appendAudit(
      ctx,
      null,
      "OutputDestinationConfig",
      dt.destination.destinationConfigId,
      "destination_updated",
      {
        documentTypeId,
        enableDynamicJsonDb: dt.destination.enableDynamicJsonDb,
        enableExcelExport: dt.destination.enableExcelExport,
      }
    );
    return structuredClone(dt.destination);
  }

  // --- C. Documents, Queue & SSE ---

  public async listDocuments(
    ctx: ActorContext,
    query?: ListDocumentsQuery
  ): Promise<PaginatedResponse<DocumentListItemDto>> {
    const page = Math.max(1, query?.page ?? 1);
    const pageSize = Math.max(1, Math.min(100, query?.pageSize ?? 20));
    const hydratedJobs = this.hydrateQueuePositions(this.state.jobs);

    let items: DocumentListItemDto[] = this.state.documents
      .filter((d) => d.workspaceId === ctx.workspaceId)
      .map((doc) => {
        const dt = this.state.documentTypes.find(
          (t) => t.documentTypeId === doc.documentTypeId
        );
        const docJobs = hydratedJobs
          .filter((j) => j.documentId === doc.documentId)
          .sort((a, b) => b.queueSeq - a.queueSeq);
        const latestJob = docJobs[0] ?? null;
        const runCount = this.state.runs.filter(
          (r) => r.documentId === doc.documentId
        ).length;
        return {
          documentId: doc.documentId,
          workspaceId: doc.workspaceId,
          documentTypeId: doc.documentTypeId,
          documentTypeVersionId: doc.documentTypeVersionId,
          documentTypeName: doc.documentTypeName,
          originalFileName: doc.originalFileName,
          contentType: doc.contentType,
          fileSizeBytes: doc.fileSizeBytes,
          pageCount: doc.pageCount,
          reviewStatus: doc.reviewStatus,
          latestJob,
          runCount,
          dbSyncStatus: this.computeDbSyncStatus(
            doc,
            dt?.destination.enableDynamicJsonDb ?? true
          ),
          exportStatus: this.computeExportStatus(doc),
          hasUnapprovedDraft: doc.hasUnapprovedDraft,
          createdByActor: doc.createdByActor,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        };
      });

    if (query?.documentTypeId) {
      items = items.filter((d) => d.documentTypeId === query.documentTypeId);
    }
    if (query?.reviewStatus) {
      items = items.filter((d) => d.reviewStatus === query.reviewStatus);
    }
    if (query?.jobStatus) {
      items = items.filter((d) => d.latestJob?.status === query.jobStatus);
    }
    if (query?.q && query.q.trim()) {
      const needle = query.q.trim().toLowerCase();
      items = items.filter(
        (d) =>
          d.originalFileName.toLowerCase().includes(needle) ||
          d.documentTypeName.toLowerCase().includes(needle)
      );
    }

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const totalCount = items.length;
    const start = (page - 1) * pageSize;

    return {
      items: structuredClone(items.slice(start, start + pageSize)),
      page,
      pageSize,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    };
  }

  private enforceCapabilityGuard(
    providerType: ProviderType,
    processingMode: ProcessingMode,
    pageCount: number
  ): void {
    if (providerType === "LOCAL_CPU" && processingMode === "VISION") {
      throwProblem(
        422,
        "PROVIDER_MODE_UNSUPPORTED",
        "Processing mode is not supported by selected provider",
        "LOCAL_CPU ไม่รองรับโหมด VISION กรุณาเปลี่ยนเป็นโหมด OCR หรือสลับ Provider เป็น MOCK_FOUNDRY (BR-09)",
        { processingMode: ["VISION is not supported by LOCAL_CPU"] }
      );
    }
    if (
      providerType === "LOCAL_CPU" &&
      pageCount > SYSTEM_LIMITS.LOCAL_CPU_MAX_PAGES
    ) {
      throwProblem(
        422,
        "LOCAL_CPU_PAGE_LIMIT_EXCEEDED",
        "Local CPU page limit exceeded",
        `เอกสารมี ${pageCount} หน้า เกินโควต้าสูงสุด ${SYSTEM_LIMITS.LOCAL_CPU_MAX_PAGES} หน้าของ Local CPU (BR-11)`
      );
    }
  }

  public async uploadDocument(
    ctx: ActorContext,
    req: UploadDocumentRequest,
    _options?: IdempotencyOptions
  ): Promise<UploadDocumentResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);

    const dt = this.state.documentTypes.find(
      (t) =>
        t.workspaceId === ctx.workspaceId &&
        t.documentTypeId === req.documentTypeId &&
        t.status === "ACTIVE"
    );
    if (!dt) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Active document type not found",
        "ไม่พบประเภทเอกสารที่เปิดใช้งานสำหรับอัปโหลด"
      );
    }

    const lowerName = req.file.name.toLowerCase();
    const contentType: "application/pdf" | "image/jpeg" | "image/png" =
      lowerName.endsWith(".pdf")
        ? "application/pdf"
        : lowerName.endsWith(".png")
          ? "image/png"
          : lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")
            ? "image/jpeg"
            : throwProblem(
                415,
                "UNSUPPORTED_MEDIA_TYPE",
                "Unsupported file format",
                "รองรับเฉพาะไฟล์ PDF, JPG, JPEG และ PNG เท่านั้น (BR-11)"
              );

    if (req.file.size > SYSTEM_LIMITS.MAX_DOCUMENT_SIZE_BYTES) {
      throwProblem(
        413,
        "FILE_TOO_LARGE",
        "Document file exceeds 20 MB",
        "ขนาดไฟล์ต้องไม่เกิน 20 MB (BR-11)"
      );
    }

    const providerCfg = await this.getProviderConfig(ctx);
    const providerType = req.providerType ?? providerCfg.activeProvider;
    const processingMode = req.processingMode ?? dt.defaultProcessingMode;
    // Allow testing >5 page limit in mock mode via filename hint e.g. "6pages.pdf"
    const pageHintMatch = /(\d+)\s*pages?/i.exec(req.file.name);
    const pageCount =
      contentType === "application/pdf"
        ? Math.max(1, Number.parseInt(pageHintMatch?.[1] ?? "1", 10))
        : 1;

    this.enforceCapabilityGuard(providerType, processingMode, pageCount);

    const now = nowIso();
    const docId = generateUuid();
    const doc: DocumentCoreDto = {
      documentId: docId,
      workspaceId: ctx.workspaceId,
      documentTypeId: dt.documentTypeId,
      documentTypeName: dt.name,
      documentTypeVersionId: dt.currentVersion.documentTypeVersionId,
      originalFileName: req.file.name,
      contentType,
      fileSizeBytes: Math.max(req.file.size, 1),
      sha256: generateUuid().replace(/-/g, "").repeat(2),
      pageCount,
      reviewStatus: "PENDING_EXTRACTION",
      currentRevisionId: null,
      latestApprovedRevisionId: null,
      hasUnapprovedDraft: false,
      rowVersion: "v1",
      createdByActor: ctx.actorId,
      createdAt: now,
      updatedAt: now,
    };

    this.state.documents.unshift(doc);
    this.uploadedFiles.set(docId, req.file);
    this.appendAudit(ctx, docId, "Document", docId, "document_uploaded", {
      fileName: doc.originalFileName,
      documentTypeId: doc.documentTypeId,
      pageCount,
    });

    const job = this.enqueueJobInternal(
      ctx,
      doc,
      providerType,
      processingMode,
      providerCfg,
      req.mockScenario ?? providerCfg.settings.mockFoundry.mockScenario,
      providerCfg.settings.mockFoundry.mockLatencyMs,
      1,
      null
    );

    return {
      document: structuredClone(doc),
      job: structuredClone(job),
    };
  }

  private enqueueJobInternal(
    ctx: ActorContext,
    doc: DocumentCoreDto,
    providerType: ProviderType,
    processingMode: ProcessingMode,
    providerCfg: WorkspaceProviderConfigDto,
    scenario: MockScenario,
    latencyMs: number,
    attemptNumber: number,
    parentJobId: string | null
  ): QueueJobDto {
    const queueLane = providerType === "LOCAL_CPU" ? "LOCAL_CPU" : "FOUNDRY";
    const job: QueueJobDto = {
      jobId: generateUuid(),
      queueSeq: this.state.nextQueueSeq++,
      workspaceId: ctx.workspaceId,
      documentId: doc.documentId,
      documentFileName: doc.originalFileName,
      documentTypeName: doc.documentTypeName,
      queueLane,
      providerType,
      processingMode,
      modelSnapshot: {
        ocrModel: processingMode === "OCR" ? providerCfg.ocrModel : null,
        llmModel: processingMode === "OCR" ? providerCfg.llmModel : null,
        visionModel: processingMode === "VISION" ? providerCfg.visionModel : null,
      },
      status: "QUEUED",
      cancelRequested: false,
      progressStage: "QUEUED",
      currentPage: 0,
      totalPages: doc.pageCount,
      queuePosition: null,
      elapsedMs: 0,
      errorCode: null,
      errorMessage: null,
      attemptNumber,
      parentJobId,
      requestedByActor: ctx.actorId,
      requestedByRole: ctx.actorRole,
      enqueuedAt: nowIso(),
      startedAt: null,
      completedAt: null,
    };

    this.state.jobs.push(job);
    this.appendAudit(
      ctx,
      doc.documentId,
      "ProcessingQueueItem",
      job.jobId,
      "job_queued",
      {
        queueLane,
        providerType,
        processingMode,
        attemptNumber,
      }
    );

    const [hydrated] = this.hydrateQueuePositions([job]);
    this.emitEvent(ctx.workspaceId, {
      event: "job.queued",
      data: structuredClone(hydrated ?? job),
    });

    if (queueLane === "LOCAL_CPU") {
      this.pumpLocalCpuQueue(ctx.workspaceId);
    } else {
      this.startMockJobExecution(job, scenario, latencyMs);
    }

    return hydrated ?? job;
  }

  public async getDocument(
    ctx: ActorContext,
    documentId: string
  ): Promise<DocumentDetailDto> {
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document not found",
        `ไม่พบเอกสาร ${documentId}`
      );
    }
    const dt = this.state.documentTypes.find(
      (t) => t.documentTypeId === doc.documentTypeId
    );
    if (!dt) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document type not found",
        `ไม่พบประเภทเอกสารของ ${documentId}`
      );
    }

    const hydratedJobs = this.hydrateQueuePositions(
      this.state.jobs.filter((j) => j.documentId === documentId)
    ).sort((a, b) => b.queueSeq - a.queueSeq);
    const activeJobs = hydratedJobs.filter(
      (j) => j.status === "QUEUED" || j.status === "PROCESSING"
    );

    const runsSummary: ExtractionRunSummaryDto[] = this.state.runs
      .filter((r) => r.documentId === documentId)
      .sort((a, b) => b.runNumber - a.runNumber)
      .map(
        ({
          rawOcrText: _a,
          rawModelOutput: _b,
          extractedData: _c,
          parseErrorMessage: _d,
          validationIssues: _e,
          promptTokens: _f,
          completionTokens: _g,
          ...summary
        }) => summary
      );

    const currentRevision =
      this.state.revisions.find(
        (rev) => rev.revisionId === doc.currentRevisionId
      ) ?? null;
    const latestApprovedRevision =
      this.state.revisions.find(
        (rev) => rev.revisionId === doc.latestApprovedRevisionId
      ) ?? null;
    const dbCommit =
      this.state.dynamicRecords.find((r) => r.documentId === documentId) ?? null;
    const docExports = this.state.exports
      .filter((e) => e.documentId === documentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const latestExport = docExports[0]
      ? {
          ...docExports[0],
          isStale:
            docExports[0].approvedRevisionId !== doc.latestApprovedRevisionId,
        }
      : null;

    return structuredClone({
      document: doc,
      documentTypeVersion: dt.currentVersion,
      destination: dt.destination,
      latestJob: hydratedJobs[0] ?? null,
      activeJobs,
      runsSummary,
      currentRevision,
      latestApprovedRevision,
      dbCommit,
      latestExport,
      exportStatus: this.computeExportStatus(doc),
    });
  }

  public async fetchDocumentFile(
    ctx: ActorContext,
    documentId: string
  ): Promise<DownloadedFile> {
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document not found",
        `ไม่พบเอกสาร ${documentId}`
      );
    }
    const uploaded = this.uploadedFiles.get(documentId);
    if (uploaded) {
      return {
        blob: uploaded,
        fileName: doc.originalFileName,
        contentType: uploaded.type || doc.contentType,
      };
    }
    return {
      blob: createPlaceholderDocumentSvg(doc),
      fileName: doc.originalFileName,
      contentType: "image/svg+xml",
    };
  }

  public async listJobs(
    ctx: ActorContext,
    query?: ListJobsQuery
  ): Promise<QueueJobDto[]> {
    let jobs = this.hydrateQueuePositions(
      this.state.jobs.filter((j) => j.workspaceId === ctx.workspaceId)
    );
    if (query?.lane) {
      jobs = jobs.filter((j) => j.queueLane === query.lane);
    }
    if (query?.status) {
      jobs = jobs.filter((j) => j.status === query.status);
    }
    if (query?.documentId) {
      jobs = jobs.filter((j) => j.documentId === query.documentId);
    }
    jobs.sort((a, b) => b.queueSeq - a.queueSeq);
    return structuredClone(jobs);
  }

  public async getJob(ctx: ActorContext, jobId: string): Promise<QueueJobDto> {
    const found = this.hydrateQueuePositions(this.state.jobs).find(
      (j) => j.workspaceId === ctx.workspaceId && j.jobId === jobId
    );
    if (!found) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Job not found",
        `ไม่พบคิวงาน ${jobId}`
      );
    }
    return structuredClone(found);
  }

  public subscribeJobStream(
    ctx: ActorContext,
    options: JobStreamSubscriptionOptions
  ): UnsubscribeFn {
    const subscriber: StreamSubscriber = {
      workspaceId: ctx.workspaceId,
      documentId: options.documentId,
      onEvent: options.onEvent,
    };
    this.subscribers.add(subscriber);
    options.onTransportChange?.("sse");
    return () => {
      this.subscribers.delete(subscriber);
    };
  }

  public async triggerRun(
    ctx: ActorContext,
    documentId: string,
    req: TriggerRunRequest,
    _options?: IdempotencyOptions
  ): Promise<TriggerRunResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Document not found",
        `ไม่พบเอกสาร ${documentId}`
      );
    }

    this.enforceCapabilityGuard(
      req.providerType,
      req.processingMode,
      doc.pageCount
    );
    const providerCfg = await this.getProviderConfig(ctx);
    const job = this.enqueueJobInternal(
      ctx,
      doc,
      req.providerType,
      req.processingMode,
      providerCfg,
      req.mockScenario ?? providerCfg.settings.mockFoundry.mockScenario,
      req.mockLatencyMs ?? providerCfg.settings.mockFoundry.mockLatencyMs,
      1,
      null
    );
    return { job: structuredClone(job) };
  }

  public async cancelJob(
    ctx: ActorContext,
    jobId: string
  ): Promise<CancelJobResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const job = this.state.jobs.find(
      (j) => j.workspaceId === ctx.workspaceId && j.jobId === jobId
    );
    if (!job) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Job not found",
        `ไม่พบงาน ${jobId}`
      );
    }
    if (
      ctx.actorRole === "OPERATOR" &&
      job.requestedByActor !== ctx.actorId
    ) {
      throwProblem(
        403,
        "FORBIDDEN_ROLE",
        "Cannot cancel another user's job",
        "Operator ยกเลิกได้เฉพาะงานที่ตนเองส่งเข้าคิวเท่านั้น"
      );
    }
    if (job.status !== "QUEUED" && job.status !== "PROCESSING") {
      throwProblem(
        409,
        "JOB_NOT_CANCELLABLE",
        "Job is already terminal",
        `ไม่สามารถยกเลิกงานในสถานะ ${job.status} ได้`
      );
    }

    job.cancelRequested = true;
    if (job.status === "QUEUED") {
      job.status = "CANCELLED";
      job.progressStage = "CANCELLED";
      job.completedAt = nowIso();
      this.appendAudit(
        ctx,
        job.documentId,
        "ProcessingQueueItem",
        job.jobId,
        "job_cancelled",
        { previousStatus: "QUEUED", mode: "immediate" }
      );
      this.emitEvent(ctx.workspaceId, {
        event: "job.cancelled",
        data: structuredClone(job),
      });
      if (job.queueLane === "LOCAL_CPU") {
        this.broadcastLocalPositions(ctx.workspaceId);
      }
    }

    return {
      jobId: job.jobId,
      status: job.status,
      cancelRequested: job.cancelRequested,
    };
  }

  public async retryJob(
    ctx: ActorContext,
    jobId: string,
    req?: RetryJobRequest
  ): Promise<RetryJobResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const prev = this.state.jobs.find(
      (j) => j.workspaceId === ctx.workspaceId && j.jobId === jobId
    );
    if (!prev) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Job not found",
        `ไม่พบงาน ${jobId}`
      );
    }
    if (prev.status !== "FAILED" && prev.status !== "CANCELLED") {
      throwProblem(
        409,
        "VALIDATION_FAILED",
        "Job cannot be retried",
        "กด Retry ได้เฉพาะงานสถานะ FAILED หรือ CANCELLED เท่านั้น"
      );
    }
    const doc = this.state.documents.find(
      (d) => d.documentId === prev.documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }

    const providerType = req?.providerType ?? prev.providerType;
    const processingMode = req?.processingMode ?? prev.processingMode;
    this.enforceCapabilityGuard(providerType, processingMode, doc.pageCount);
    const providerCfg = await this.getProviderConfig(ctx);

    const newJob = this.enqueueJobInternal(
      ctx,
      doc,
      providerType,
      processingMode,
      providerCfg,
      "SUCCESS",
      providerCfg.settings.mockFoundry.mockLatencyMs,
      prev.attemptNumber + 1,
      prev.jobId
    );
    return { job: structuredClone(newJob) };
  }

  // --- D. Review, Compare, Draft & Approve ---

  public async listRuns(
    ctx: ActorContext,
    documentId: string
  ): Promise<ExtractionRunSummaryDto[]> {
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    return structuredClone(
      this.state.runs
        .filter((r) => r.documentId === documentId)
        .sort((a, b) => b.runNumber - a.runNumber)
        .map(
          ({
            rawOcrText: _a,
            rawModelOutput: _b,
            extractedData: _c,
            parseErrorMessage: _d,
            validationIssues: _e,
            promptTokens: _f,
            completionTokens: _g,
            ...summary
          }) => summary
        )
    );
  }

  public async getRun(
    ctx: ActorContext,
    documentId: string,
    runId: string
  ): Promise<ExtractionRunDetailDto> {
    const run = this.state.runs.find(
      (r) => r.documentId === documentId && r.runId === runId
    );
    if (!run) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Run not found",
        `ไม่พบผลรัน ${runId}`
      );
    }
    return structuredClone(run);
  }

  public async compareRuns(
    ctx: ActorContext,
    documentId: string,
    leftRunId: string,
    rightRunId: string
  ): Promise<CompareRunsResponse> {
    const detail = await this.getDocument(ctx, documentId);
    const leftRun = await this.getRun(ctx, documentId, leftRunId);
    const rightRun = await this.getRun(ctx, documentId, rightRunId);
    const { fieldDiffs, lineItemDiffs } = computeRunDiffs(
      detail.documentTypeVersion.schema,
      leftRun.extractedData,
      rightRun.extractedData
    );
    this.appendAudit(ctx, documentId, "Document", documentId, "compare_opened", {
      leftRunId,
      rightRunId,
    });
    return { leftRun, rightRun, fieldDiffs, lineItemDiffs };
  }

  public async resolveCompare(
    ctx: ActorContext,
    documentId: string,
    req: ResolveCompareRequest
  ): Promise<ResolveCompareResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    if (doc.rowVersion !== req.rowVersion) {
      throwProblem(
        409,
        "CONCURRENCY_CONFLICT",
        "Document changed",
        "เอกสารถูกแก้ไขโดยผู้ใช้อื่น กรุณารีเฟรช"
      );
    }
    const dt = this.state.documentTypes.find(
      (t) => t.documentTypeId === doc.documentTypeId
    );
    if (!dt) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document type not found", "ไม่พบประเภทเอกสาร");
    }

    const validation = validateExtractedData(
      dt.currentVersion.schema,
      req.resolvedData
    );
    const revNum =
      this.state.revisions.filter((r) => r.documentId === documentId).length + 1;
    const revision: DocumentRevisionDto = {
      revisionId: generateUuid(),
      documentId,
      documentTypeVersionId: doc.documentTypeVersionId,
      revisionNumber: revNum,
      revisionKind: "COMPARE_RESOLVED",
      sourceRunId:
        req.strategy === "PROMOTE_RIGHT" ? req.rightRunId : req.leftRunId,
      compareLeftRunId: req.leftRunId,
      compareRightRunId: req.rightRunId,
      fieldProvenance: structuredClone(req.fieldProvenance),
      data: structuredClone(req.resolvedData),
      isValid: validation.isValid,
      validationErrors: validation.errors,
      createdByActor: ctx.actorId,
      createdByRole: ctx.actorRole,
      createdAt: nowIso(),
    };

    this.state.revisions.push(revision);
    doc.currentRevisionId = revision.revisionId;
    doc.reviewStatus = "NEEDS_REVIEW";
    doc.hasUnapprovedDraft = true;
    doc.rowVersion = nextRowVersion(doc.rowVersion);
    doc.updatedAt = nowIso();

    this.appendAudit(
      ctx,
      documentId,
      "DocumentRevision",
      revision.revisionId,
      "compare_resolved",
      {
        strategy: req.strategy,
        leftRunId: req.leftRunId,
        rightRunId: req.rightRunId,
        revisionNumber: revNum,
      }
    );

    return {
      revision: structuredClone(revision),
      validation,
      rowVersion: doc.rowVersion,
    };
  }

  public async saveDraft(
    ctx: ActorContext,
    documentId: string,
    req: SaveDraftRequest
  ): Promise<SaveDraftResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    if (doc.rowVersion !== req.rowVersion) {
      throwProblem(
        409,
        "CONCURRENCY_CONFLICT",
        "Document changed",
        "เอกสารถูกแก้ไขโดยผู้ใช้อื่น กรุณารีเฟรช"
      );
    }
    const dt = this.state.documentTypes.find(
      (t) => t.documentTypeId === doc.documentTypeId
    );
    if (!dt) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document type not found", "ไม่พบประเภทเอกสาร");
    }

    const previousRev = this.state.revisions.find(
      (r) => r.revisionId === doc.currentRevisionId
    );
    const validation = validateExtractedData(dt.currentVersion.schema, req.data);
    const revNum =
      this.state.revisions.filter((r) => r.documentId === documentId).length + 1;
    const revision: DocumentRevisionDto = {
      revisionId: generateUuid(),
      documentId,
      documentTypeVersionId: doc.documentTypeVersionId,
      revisionNumber: revNum,
      revisionKind: "DRAFT",
      sourceRunId: previousRev?.sourceRunId ?? null,
      compareLeftRunId: null,
      compareRightRunId: null,
      fieldProvenance: null,
      data: structuredClone(req.data),
      isValid: validation.isValid,
      validationErrors: validation.errors,
      createdByActor: ctx.actorId,
      createdByRole: ctx.actorRole,
      createdAt: nowIso(),
    };

    this.state.revisions.push(revision);
    doc.currentRevisionId = revision.revisionId;
    doc.reviewStatus = "NEEDS_REVIEW";
    doc.hasUnapprovedDraft = true;
    doc.rowVersion = nextRowVersion(doc.rowVersion);
    doc.updatedAt = nowIso();

    const changedFields: JsonObject = {};
    for (const key of Object.keys(req.data)) {
      const oldVal = previousRev?.data[key] ?? null;
      const newVal = req.data[key] ?? null;
      if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
        changedFields[key] = { old: oldVal, new: newVal };
      }
    }

    this.appendAudit(
      ctx,
      documentId,
      "DocumentRevision",
      revision.revisionId,
      "field_edited",
      { revisionNumber: revNum, changes: changedFields }
    );

    return {
      revision: structuredClone(revision),
      validation,
      rowVersion: doc.rowVersion,
    };
  }

  public async approveDocument(
    ctx: ActorContext,
    documentId: string,
    req: ApproveDocumentRequest,
    _options?: IdempotencyOptions
  ): Promise<ApproveDocumentResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    if (doc.rowVersion !== req.rowVersion) {
      throwProblem(
        409,
        "CONCURRENCY_CONFLICT",
        "Document changed",
        "เอกสารถูกแก้ไขโดยผู้ใช้อื่น กรุณารีเฟรช"
      );
    }
    const dt = this.state.documentTypes.find(
      (t) => t.documentTypeId === doc.documentTypeId
    );
    if (!dt) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document type not found", "ไม่พบประเภทเอกสาร");
    }

    const validation = validateExtractedData(dt.currentVersion.schema, req.data);
    if (!validation.isValid) {
      const errorMap: Record<string, string[]> = {};
      for (const err of validation.errors) {
        const list = errorMap[err.path] ?? [];
        list.push(err.message);
        errorMap[err.path] = list;
      }
      throwProblem(
        422,
        "APPROVAL_VALIDATION_FAILED",
        "Approval validation gate failed",
        "ไม่สามารถอนุมัติได้ เนื่องจากยังมีฟิลด์บังคับว่างหรือชนิดข้อมูลไม่ถูกต้อง (BR-16)",
        errorMap
      );
    }

    const now = nowIso();
    const revNum =
      this.state.revisions.filter((r) => r.documentId === documentId).length + 1;
    const approvedRev: DocumentRevisionDto = {
      revisionId: generateUuid(),
      documentId,
      documentTypeVersionId: doc.documentTypeVersionId,
      revisionNumber: revNum,
      revisionKind: "APPROVED",
      sourceRunId: req.sourceRunId ?? null,
      compareLeftRunId: null,
      compareRightRunId: null,
      fieldProvenance: null,
      data: structuredClone(req.data),
      isValid: true,
      validationErrors: [],
      createdByActor: ctx.actorId,
      createdByRole: ctx.actorRole,
      createdAt: now,
    };

    this.state.revisions.push(approvedRev);
    doc.reviewStatus = "APPROVED";
    doc.currentRevisionId = approvedRev.revisionId;
    doc.latestApprovedRevisionId = approvedRev.revisionId;
    doc.hasUnapprovedDraft = false;
    doc.rowVersion = nextRowVersion(doc.rowVersion);
    doc.updatedAt = now;

    this.appendAudit(
      ctx,
      documentId,
      "DocumentRevision",
      approvedRev.revisionId,
      "document_approved",
      { revisionNumber: revNum }
    );

    let dbCommit: DynamicJsonRecordDto | null = null;
    if ((req.commitDbIfEnabled ?? true) && dt.destination.enableDynamicJsonDb) {
      dbCommit = this.upsertDynamicRecordInternal(ctx, doc, approvedRev);
    }

    return {
      document: structuredClone(doc),
      approvedRevision: structuredClone(approvedRev),
      dbCommit: structuredClone(dbCommit),
      exportStatus: this.computeExportStatus(doc),
    };
  }

  private upsertDynamicRecordInternal(
    ctx: ActorContext,
    doc: DocumentCoreDto,
    approvedRev: DocumentRevisionDto
  ): DynamicJsonRecordDto {
    const now = nowIso();
    const existing = this.state.dynamicRecords.find(
      (r) => r.documentId === doc.documentId
    );
    if (!existing) {
      const created: DynamicJsonRecordDto = {
        recordId: generateUuid(),
        workspaceId: ctx.workspaceId,
        documentId: doc.documentId,
        documentFileName: doc.originalFileName,
        documentTypeId: doc.documentTypeId,
        documentTypeName: doc.documentTypeName,
        documentTypeVersionId: doc.documentTypeVersionId,
        approvedRevisionId: approvedRev.revisionId,
        sourceRunId: approvedRev.sourceRunId,
        commitVersion: 1,
        payload: structuredClone(approvedRev.data),
        committedByActor: ctx.actorId,
        committedAt: now,
        updatedAt: now,
      };
      this.state.dynamicRecords.unshift(created);
      this.appendAudit(
        ctx,
        doc.documentId,
        "DynamicJsonRecord",
        created.recordId,
        "json_db_saved",
        { commitVersion: 1, revisionNumber: approvedRev.revisionNumber }
      );
      return created;
    }

    if (existing.approvedRevisionId === approvedRev.revisionId) {
      return existing;
    }

    existing.approvedRevisionId = approvedRev.revisionId;
    existing.sourceRunId = approvedRev.sourceRunId;
    existing.commitVersion += 1;
    existing.payload = structuredClone(approvedRev.data);
    existing.committedByActor = ctx.actorId;
    existing.updatedAt = now;

    this.appendAudit(
      ctx,
      doc.documentId,
      "DynamicJsonRecord",
      existing.recordId,
      "json_db_saved",
      {
        commitVersion: existing.commitVersion,
        revisionNumber: approvedRev.revisionNumber,
      }
    );
    return existing;
  }

  // --- E. Dynamic JSON DB & Excel Export ---

  public async commitDb(
    ctx: ActorContext,
    documentId: string,
    _options?: IdempotencyOptions
  ): Promise<CommitDbResponse> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    if (doc.reviewStatus !== "APPROVED" || !doc.latestApprovedRevisionId) {
      throwProblem(
        409,
        "DOCUMENT_NOT_APPROVED",
        "Document must be approved before committing",
        "ต้องอนุมัติเอกสารก่อนบันทึกลง Dynamic JSON DB (BR-06)"
      );
    }
    const dt = this.state.documentTypes.find(
      (t) => t.documentTypeId === doc.documentTypeId
    );
    if (!dt?.destination.enableDynamicJsonDb) {
      throwProblem(
        422,
        "DESTINATION_NOT_ENABLED",
        "Dynamic JSON DB destination disabled",
        "ประเภทเอกสารนี้ไม่ได้เปิดใช้งานปลายทาง Dynamic JSON DB"
      );
    }
    const approvedRev = this.state.revisions.find(
      (r) => r.revisionId === doc.latestApprovedRevisionId
    );
    if (!approvedRev) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Approved revision missing", "ไม่พบ Revision ที่อนุมัติ");
    }

    const existing = this.state.dynamicRecords.find(
      (r) => r.documentId === doc.documentId
    );
    const alreadyUpToDate =
      existing?.approvedRevisionId === approvedRev.revisionId;
    const saved = this.upsertDynamicRecordInternal(ctx, doc, approvedRev);

    return {
      recordId: saved.recordId,
      commitVersion: saved.commitVersion,
      approvedRevisionId: saved.approvedRevisionId,
      alreadyUpToDate,
    };
  }

  public async listDynamicRecords(
    ctx: ActorContext,
    query?: ListDynamicRecordsQuery
  ): Promise<PaginatedResponse<DynamicJsonRecordDto>> {
    const page = Math.max(1, query?.page ?? 1);
    const pageSize = Math.max(1, Math.min(100, query?.pageSize ?? 20));
    let items = this.state.dynamicRecords.filter(
      (r) => r.workspaceId === ctx.workspaceId
    );
    if (query?.documentTypeId) {
      items = items.filter((r) => r.documentTypeId === query.documentTypeId);
    }
    if (query?.documentId) {
      items = items.filter((r) => r.documentId === query.documentId);
    }
    const totalCount = items.length;
    const start = (page - 1) * pageSize;
    return {
      items: structuredClone(items.slice(start, start + pageSize)),
      page,
      pageSize,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    };
  }

  public async exportExcel(
    ctx: ActorContext,
    documentId: string,
    _options?: IdempotencyOptions
  ): Promise<ExcelExportArtifactDto> {
    requireRole(ctx, ["WORKSPACE_ADMIN", "OPERATOR"]);
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    if (doc.reviewStatus !== "APPROVED" || !doc.latestApprovedRevisionId) {
      throwProblem(
        409,
        "DOCUMENT_NOT_APPROVED",
        "Document must be approved before export",
        "ต้องอนุมัติเอกสารก่อน Export Excel (BR-16)"
      );
    }
    const dt = this.state.documentTypes.find(
      (t) => t.documentTypeId === doc.documentTypeId
    );
    if (
      !dt?.destination.enableExcelExport ||
      !dt.destination.excelTemplateId
    ) {
      throwProblem(
        422,
        "DESTINATION_NOT_ENABLED",
        "Excel export destination disabled",
        "ประเภทเอกสารนี้ยังไม่ได้เปิดใช้งานหรือผูก Excel Template (BR-07)"
      );
    }
    const approvedRev = this.state.revisions.find(
      (r) => r.revisionId === doc.latestApprovedRevisionId
    );
    if (!approvedRev) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Approved revision missing", "ไม่พบ Revision ที่อนุมัติ");
    }

    const exportId = generateUuid();
    const baseName = doc.originalFileName.replace(/\.[^.]+$/, "");
    const artifact: ExcelExportArtifactDto = {
      exportId,
      workspaceId: ctx.workspaceId,
      documentId: doc.documentId,
      documentTypeVersionId: doc.documentTypeVersionId,
      excelTemplateId: dt.destination.excelTemplateId,
      approvedRevisionId: approvedRev.revisionId,
      revisionNumber: approvedRev.revisionNumber,
      fileName: `${baseName}-rev${approvedRev.revisionNumber}.xlsx`,
      fileSizeBytes: 18_432,
      sha256: generateUuid().replace(/-/g, "").repeat(2),
      isStale: false,
      downloadUrl: `/api/v1/exports/${exportId}/download`,
      createdByActor: ctx.actorId,
      createdAt: nowIso(),
    };

    this.state.exports.unshift(artifact);
    this.appendAudit(
      ctx,
      doc.documentId,
      "ExcelExportArtifact",
      exportId,
      "excel_exported",
      { fileName: artifact.fileName, revisionNumber: artifact.revisionNumber }
    );
    return structuredClone(artifact);
  }

  public async listExports(
    ctx: ActorContext,
    documentId: string
  ): Promise<ExcelExportArtifactDto[]> {
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    return structuredClone(
      this.state.exports
        .filter((e) => e.documentId === documentId)
        .map((e) => ({
          ...e,
          isStale: e.approvedRevisionId !== doc.latestApprovedRevisionId,
        }))
    );
  }

  public async downloadExport(
    ctx: ActorContext,
    exportId: string
  ): Promise<DownloadedFile> {
    const artifact = this.state.exports.find(
      (e) => e.workspaceId === ctx.workspaceId && e.exportId === exportId
    );
    if (!artifact) {
      throwProblem(
        404,
        "RESOURCE_NOT_FOUND",
        "Export artifact not found",
        `ไม่พบไฟล์ Export ${exportId}`
      );
    }
    const content = `Mock Excel Export Artifact\nFile: ${artifact.fileName}\nRevision: ${artifact.revisionNumber}\nGenerated: ${artifact.createdAt}\n`;
    return {
      blob: new Blob([content], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      fileName: artifact.fileName,
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  // --- F. Revisions & Audit Trail ---

  public async listRevisions(
    ctx: ActorContext,
    documentId: string
  ): Promise<DocumentRevisionDto[]> {
    const doc = this.state.documents.find(
      (d) => d.workspaceId === ctx.workspaceId && d.documentId === documentId
    );
    if (!doc) {
      throwProblem(404, "RESOURCE_NOT_FOUND", "Document not found", "ไม่พบเอกสาร");
    }
    return structuredClone(
      this.state.revisions
        .filter((r) => r.documentId === documentId)
        .sort((a, b) => b.revisionNumber - a.revisionNumber)
    );
  }

  public async listAuditEvents(
    ctx: ActorContext,
    query?: ListAuditEventsQuery
  ): Promise<PaginatedResponse<AuditEventDto>> {
    const page = Math.max(1, query?.page ?? 1);
    const pageSize = Math.max(1, Math.min(100, query?.pageSize ?? 50));
    let items = this.state.auditEvents.filter(
      (e) => e.workspaceId === ctx.workspaceId
    );
    if (query?.documentId) {
      items = items.filter((e) => e.documentId === query.documentId);
    }
    if (query?.eventType) {
      items = items.filter((e) => e.eventType === query.eventType);
    }
    const totalCount = items.length;
    const start = (page - 1) * pageSize;
    return {
      items: structuredClone(items.slice(start, start + pageSize)),
      page,
      pageSize,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    };
  }
}
