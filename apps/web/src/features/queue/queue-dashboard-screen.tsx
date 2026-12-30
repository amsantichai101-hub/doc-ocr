"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Cpu,
  FileCheck2,
  FileText,
  FlaskConical,
  GitCompareArrows,
  History,
  Loader2,
  Radio,
  RotateCcw,
  Search,
  Sparkles,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  isDocOcrApiError,
  MOCK_SCENARIOS,
  SYSTEM_LIMITS,
  type DocumentListItemDto,
  type DocumentReviewStatus,
  type DocumentTypeSummaryDto,
  type MockScenario,
  type ProcessingMode,
  type ProviderType,
  type QueueJobDto,
} from "@/lib/contracts";
import { useWorkspace } from "@/providers/workspace-context";
import { RoleGuardBanner } from "@/features/shared/role-banner";
import {
  dbSyncStatusMeta,
  exportStatusMeta,
  formatBytes,
  formatDateTimeTh,
  formatDurationMs,
  jobStatusMeta,
  progressStageLabel,
  providerBadgeTone,
  providerLabel,
  reviewStatusMeta,
} from "@/features/shared/format";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];

function isAllowedFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function estimateStageProgress(job: QueueJobDto): number {
  if (job.status === "COMPLETED") return 100;
  if (job.status === "QUEUED") return 5;
  switch (job.progressStage) {
    case "OCR_RUNNING":
      return 35;
    case "LLM_BOOTING":
      return 50;
    case "LLM_RUNNING":
      return 75;
    case "PARSING":
    case "VALIDATING":
      return 90;
    default:
      return 20;
  }
}

export function QueueDashboardScreen() {
  const {
    apiClient,
    apiMode,
    actorContext,
    providerConfig,
    queueSummary,
    canOperateDocuments,
    canCancelJob,
    refreshWorkspaceState,
  } = useWorkspace();

  const [docTypes, setDocTypes] = React.useState<DocumentTypeSummaryDto[]>([]);
  const [jobs, setJobs] = React.useState<QueueJobDto[]>([]);
  const [documents, setDocuments] = React.useState<DocumentListItemDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);

  // Upload form state
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [selectedDocTypeId, setSelectedDocTypeId] = React.useState<string>("");
  const [uploadProvider, setUploadProvider] =
    React.useState<ProviderType>("LOCAL_CPU");
  const [uploadMode, setUploadMode] = React.useState<ProcessingMode>("OCR");
  const [mockScenario, setMockScenario] =
    React.useState<MockScenario>("SUCCESS");
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [uploadErrorCode, setUploadErrorCode] = React.useState<string | null>(
    null
  );
  const [isUploading, setIsUploading] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Filters for Documents Table
  const [searchQuery, setSearchQuery] = React.useState("");
  const [filterDocTypeId, setFilterDocTypeId] = React.useState<string>("ALL");
  const [filterReviewStatus, setFilterReviewStatus] =
    React.useState<string>("ALL");

  // Live 1-second timer tick for active PROCESSING jobs
  const [nowTick, setNowTick] = React.useState<number>(() => Date.now());
  const [busyJobId, setBusyJobId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (providerConfig) {
      setUploadProvider(providerConfig.activeProvider);
    }
  }, [providerConfig]);

  const loadData = React.useCallback(async () => {
    try {
      const [types, jobList, docPage] = await Promise.all([
        apiClient.listDocumentTypes(actorContext, "ACTIVE"),
        apiClient.listJobs(actorContext),
        apiClient.listDocuments(actorContext, { page: 1, pageSize: 50 }),
      ]);
      setDocTypes(types);
      setJobs(jobList);
      setDocuments(docPage.items);
      setSelectedDocTypeId((prev) =>
        prev && types.some((t) => t.documentTypeId === prev)
          ? prev
          : (types[0]?.documentTypeId ?? "")
      );
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "โหลดข้อมูลคิวไม่สำเร็จ"
      );
    } finally {
      setIsLoading(false);
    }
  }, [apiClient, actorContext]);

  React.useEffect(() => {
    setIsLoading(true);
    void loadData();
  }, [loadData]);

  // Subscribe to SSE / 4s polling fallback stream
  React.useEffect(() => {
    const unsubscribe = apiClient.subscribeJobStream(actorContext, {
      onEvent: (evt) => {
        if (evt.event === "queue.positions_updated") {
          setJobs((prev) =>
            prev.map((j) => {
              const found = evt.data.positions.find((p) => p.jobId === j.jobId);
              return found ? { ...j, queuePosition: found.queuePosition } : j;
            })
          );
          return;
        }
        const incoming = evt.data;
        setJobs((prev) => {
          const exists = prev.some((j) => j.jobId === incoming.jobId);
          if (exists) {
            return prev.map((j) => (j.jobId === incoming.jobId ? incoming : j));
          }
          return [incoming, ...prev];
        });
        if (
          evt.event === "job.completed" ||
          evt.event === "job.failed" ||
          evt.event === "job.cancelled"
        ) {
          void loadData();
        }
      },
    });
    return unsubscribe;
  }, [apiClient, actorContext, loadData]);

  const hasActiveProcessing = jobs.some((j) => j.status === "PROCESSING");

  React.useEffect(() => {
    if (!hasActiveProcessing) return;
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [hasActiveProcessing]);

  const isVisionBlockedOnLocalCpu =
    uploadProvider === "LOCAL_CPU" && uploadMode === "VISION";

  function handleSelectFile(file: File | null) {
    setUploadError(null);
    setUploadErrorCode(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!isAllowedFileName(file.name)) {
      setSelectedFile(null);
      setUploadError(
        "รองรับเฉพาะไฟล์ PDF, JPG, JPEG และ PNG เท่านั้น (BR-11)"
      );
      setUploadErrorCode("UNSUPPORTED_MEDIA_TYPE");
      return;
    }
    if (file.size > SYSTEM_LIMITS.MAX_DOCUMENT_SIZE_BYTES) {
      setSelectedFile(null);
      setUploadError(
        `ขนาดไฟล์ ${formatBytes(file.size)} เกินขีดจำกัดสูงสุด 20 MB (BR-11)`
      );
      setUploadErrorCode("FILE_TOO_LARGE");
      return;
    }
    setSelectedFile(file);
  }

  async function submitUpload(
    file: File,
    overrideProvider?: ProviderType,
    overrideMode?: ProcessingMode,
    overrideScenario?: MockScenario
  ) {
    if (!canOperateDocuments) return;
    if (!selectedDocTypeId) {
      toast.error("กรุณาเลือกประเภทเอกสารก่อนอัปโหลด");
      return;
    }
    const targetProvider = overrideProvider ?? uploadProvider;
    const targetMode = overrideMode ?? uploadMode;

    if (targetProvider === "LOCAL_CPU" && targetMode === "VISION") {
      setUploadError(
        "LOCAL_CPU ไม่รองรับโหมด VISION กรุณาเปลี่ยนเป็นโหมด OCR หรือสลับเป็น Mock Foundry (BR-09)"
      );
      setUploadErrorCode("PROVIDER_MODE_UNSUPPORTED");
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    setUploadErrorCode(null);
    try {
      const res = await apiClient.uploadDocument(
        actorContext,
        {
          file,
          documentTypeId: selectedDocTypeId,
          providerType: targetProvider,
          processingMode: targetMode,
          mockScenario:
            apiMode === "mock" ? (overrideScenario ?? mockScenario) : undefined,
        },
        { idempotencyKey: crypto.randomUUID() }
      );
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.success(
        `ส่ง "${res.document.originalFileName}" เข้าคิว ${providerLabel(res.job.providerType)} แล้ว`
      );
      await loadData();
      await refreshWorkspaceState();
    } catch (err) {
      if (isDocOcrApiError(err)) {
        setUploadError(err.problem.detail);
        setUploadErrorCode(err.problem.errorCode);
        toast.error(err.problem.detail);
      } else {
        setUploadError("อัปโหลดเอกสารไม่สำเร็จ");
        toast.error("อัปโหลดเอกสารไม่สำเร็จ");
      }
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDemoUpload(kind: "receipt2p" | "limit6p" | "parseErr") {
    if (kind === "receipt2p") {
      const file = new File(
        [new Blob(["Mock PDF 2 pages"], { type: "application/pdf" })],
        `receipt-demo-2pages-${Math.floor(Math.random() * 90 + 10)}.pdf`,
        { type: "application/pdf" }
      );
      await submitUpload(file, "LOCAL_CPU", "OCR", "SUCCESS");
    } else if (kind === "limit6p") {
      const file = new File(
        [new Blob(["Mock PDF 6 pages"], { type: "application/pdf" })],
        "contract-6pages.pdf",
        { type: "application/pdf" }
      );
      setSelectedFile(file);
      await submitUpload(file, "LOCAL_CPU", "OCR", "SUCCESS");
    } else {
      const file = new File(
        [new Blob(["Mock Blurry Receipt"], { type: "image/jpeg" })],
        `receipt-blur-${Math.floor(Math.random() * 90 + 10)}.jpg`,
        { type: "image/jpeg" }
      );
      await submitUpload(file, "MOCK_FOUNDRY", "OCR", "PARSE_ERROR");
    }
  }

  async function handleCancelJob(jobId: string) {
    setBusyJobId(jobId);
    try {
      await apiClient.cancelJob(actorContext, jobId);
      toast.success("ส่งคำขอยกเลิกคิวงานแล้ว");
      await loadData();
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "ไม่สามารถยกเลิกงานได้"
      );
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleRetryJob(job: QueueJobDto, switchToFoundry?: boolean) {
    setBusyJobId(job.jobId);
    try {
      const nextProvider: ProviderType = switchToFoundry
        ? "MOCK_FOUNDRY"
        : job.providerType;
      await apiClient.retryJob(actorContext, job.jobId, {
        providerType: nextProvider,
        processingMode: job.processingMode,
      });
      toast.success(
        `สร้างคิวงาน Retry ด้วย ${providerLabel(nextProvider)} แล้ว`
      );
      await loadData();
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "ไม่สามารถ Retry งานได้"
      );
    } finally {
      setBusyJobId(null);
    }
  }

  function computeLiveElapsedMs(job: QueueJobDto): number {
    if (job.status === "PROCESSING" && job.startedAt) {
      const diff = nowTick - new Date(job.startedAt).getTime();
      return Math.max(job.elapsedMs, diff > 0 ? diff : 0);
    }
    return job.elapsedMs;
  }

  const localCpuActiveJobs = jobs
    .filter(
      (j) =>
        j.queueLane === "LOCAL_CPU" &&
        (j.status === "PROCESSING" || j.status === "QUEUED")
    )
    .sort((a, b) => {
      if (a.status === "PROCESSING" && b.status !== "PROCESSING") return -1;
      if (b.status === "PROCESSING" && a.status !== "PROCESSING") return 1;
      return a.queueSeq - b.queueSeq;
    });

  const foundryActiveJobs = jobs
    .filter(
      (j) =>
        j.queueLane === "FOUNDRY" &&
        (j.status === "PROCESSING" || j.status === "QUEUED")
    )
    .sort((a, b) => a.queueSeq - b.queueSeq);

  const failedOrCancelledJobs = jobs
    .filter((j) => j.status === "FAILED" || j.status === "CANCELLED")
    .slice(0, 6);

  const filteredDocuments = React.useMemo(() => {
    return documents.filter((doc) => {
      if (filterDocTypeId !== "ALL" && doc.documentTypeId !== filterDocTypeId) {
        return false;
      }
      if (
        filterReviewStatus !== "ALL" &&
        doc.reviewStatus !== (filterReviewStatus as DocumentReviewStatus)
      ) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (
          !doc.originalFileName.toLowerCase().includes(q) &&
          !doc.documentTypeName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [documents, filterDocTypeId, filterReviewStatus, searchQuery]);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <UploadCloud className="h-5 w-5 text-primary" />
            <h1 className="text-xl font-semibold tracking-tight">
              อัปโหลดเอกสารและคิวประมวลผล (Dual-Lane Queue)
            </h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            ส่งไฟล์เข้าคิวแบบ Async (ไม่บล็อกหน้าเว็บ) พร้อมติดตามความคืบหน้า 2-Stage
            OCR → LLM แบบเรียลไทม์
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1.5 font-mono text-[11px]">
            <Radio className="h-3 w-3 text-status-success" />
            {queueSummary.transport === "sse"
              ? "Live Stream: SSE (fetch)"
              : "Fallback: Polling 4s"}
          </Badge>
        </div>
      </div>

      <RoleGuardBanner />

      {/* Top Row: Upload Card + Dual-Lane Live Queue */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Upload Card */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>อัปโหลดเอกสารใหม่</CardTitle>
            <CardDescription>
              รองรับ PDF, JPG, PNG ≤ 20 MB · Local CPU จำกัด ≤ 5 หน้า/ไฟล์และเฉพาะโหมด OCR
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {docTypes.length === 0 && !isLoading ? (
              <Alert variant="warning">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>ยังไม่มีประเภทเอกสารที่เปิดใช้งาน</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>
                    ต้องสร้างประเภทเอกสาร (Schema) อย่างน้อย 1 รายการก่อนเริ่มอัปโหลด
                  </p>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/document-types">ไปหน้าสร้างประเภทเอกสาร</Link>
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <>
                {/* Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (canOperateDocuments) setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (!canOperateDocuments) return;
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    handleSelectFile(dropped);
                  }}
                  className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-5 text-center transition-colors ${
                    !canOperateDocuments
                      ? "cursor-not-allowed border-border bg-subtle/40 opacity-60"
                      : isDragging
                        ? "border-primary bg-brand-soft/60"
                        : "border-border bg-subtle/30 hover:border-input"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    disabled={!canOperateDocuments}
                    className="hidden"
                    onChange={(e) =>
                      handleSelectFile(e.target.files?.[0] ?? null)
                    }
                  />
                  <UploadCloud className="h-7 w-7 text-primary" />
                  {selectedFile ? (
                    <div className="mt-2 space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {selectedFile.name}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {formatBytes(selectedFile.size)}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-2 space-y-0.5">
                      <p className="text-xs font-medium text-foreground">
                        ลากไฟล์มาวางที่นี่ หรือกดเลือกไฟล์จากเครื่อง
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        PDF / JPG / PNG สูงสุด 20 MB (Local CPU ≤ 5 หน้า)
                      </p>
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    disabled={!canOperateDocuments}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {selectedFile ? "เปลี่ยนไฟล์" : "เลือกไฟล์เอกสาร"}
                  </Button>
                </div>

                {/* Upload Controls */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="uploadDocType">ประเภทเอกสาร (Schema)</Label>
                    <Select
                      value={selectedDocTypeId}
                      disabled={!canOperateDocuments}
                      onValueChange={(id) => {
                        setSelectedDocTypeId(id);
                        const dt = docTypes.find((t) => t.documentTypeId === id);
                        if (dt) setUploadMode(dt.defaultProcessingMode);
                      }}
                    >
                      <SelectTrigger id="uploadDocType">
                        <SelectValue placeholder="เลือกประเภทเอกสาร" />
                      </SelectTrigger>
                      <SelectContent>
                        {docTypes.map((dt) => (
                          <SelectItem
                            key={dt.documentTypeId}
                            value={dt.documentTypeId}
                          >
                            {dt.name} (v{dt.currentVersionNumber} · {dt.fieldCount}{" "}
                            ฟิลด์)
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="uploadProvider">Provider</Label>
                    <Select
                      value={uploadProvider}
                      disabled={!canOperateDocuments}
                      onValueChange={(v) => {
                        setUploadProvider(v as ProviderType);
                        setUploadError(null);
                        setUploadErrorCode(null);
                      }}
                    >
                      <SelectTrigger id="uploadProvider">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="LOCAL_CPU">
                          Local CPU (FIFO)
                        </SelectItem>
                        <SelectItem value="MOCK_FOUNDRY">
                          Mock Foundry
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="uploadMode">โหมดประมวลผล</Label>
                    <Select
                      value={uploadMode}
                      disabled={!canOperateDocuments}
                      onValueChange={(v) => {
                        setUploadMode(v as ProcessingMode);
                        setUploadError(null);
                        setUploadErrorCode(null);
                      }}
                    >
                      <SelectTrigger id="uploadMode">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="OCR">OCR (2-Stage)</SelectItem>
                        <SelectItem value="VISION">
                          Vision (Multimodal)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {apiMode === "mock" && uploadProvider === "MOCK_FOUNDRY" && (
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="uploadMockScenario">
                        Mock Scenario (ทดสอบ Edge Cases)
                      </Label>
                      <Select
                        value={mockScenario}
                        disabled={!canOperateDocuments}
                        onValueChange={(v) =>
                          setMockScenario(v as MockScenario)
                        }
                      >
                        <SelectTrigger id="uploadMockScenario">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MOCK_SCENARIOS.map((sc) => (
                            <SelectItem key={sc} value={sc}>
                              {sc}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                {/* BR-09 Blocking Alert: Local CPU + Vision */}
                {isVisionBlockedOnLocalCpu && (
                  <Alert variant="destructive">
                    <XCircle className="h-4 w-4" />
                    <AlertTitle>
                      Local CPU ไม่รองรับโหมด Vision (BR-09)
                    </AlertTitle>
                    <AlertDescription className="space-y-2">
                      <p>
                        ระบบบล็อกการส่งงานโหมด Vision บน Local CPU เพื่อป้องกันความล้มเหลว
                        กรุณาเลือกทางออกด้านล่าง
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setUploadMode("OCR")}
                        >
                          เปลี่ยนเป็นโหมด OCR
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setUploadProvider("MOCK_FOUNDRY")}
                        >
                          สลับเป็น Mock Foundry
                        </Button>
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {/* Upload Error Alert (including BR-11 >5 pages) */}
                {uploadError && !isVisionBlockedOnLocalCpu && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>
                      อัปโหลดไม่ผ่าน ({uploadErrorCode ?? "VALIDATION_FAILED"})
                    </AlertTitle>
                    <AlertDescription className="space-y-2">
                      <p>{uploadError}</p>
                      {uploadErrorCode === "LOCAL_CPU_PAGE_LIMIT_EXCEEDED" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setUploadProvider("MOCK_FOUNDRY");
                            setUploadError(null);
                            setUploadErrorCode(null);
                          }}
                        >
                          สลับไปใช้ Mock Foundry (รองรับสูงสุด 50 หน้า)
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                <Button
                  className="w-full"
                  disabled={
                    !canOperateDocuments ||
                    !selectedFile ||
                    !selectedDocTypeId ||
                    isVisionBlockedOnLocalCpu ||
                    isUploading
                  }
                  onClick={() => {
                    if (selectedFile) void submitUpload(selectedFile);
                  }}
                >
                  {isUploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UploadCloud className="h-4 w-4" />
                  )}
                  ส่งเข้าคิวประมวลผล
                </Button>

                {/* Quick Mock Demo Triggers */}
                {apiMode === "mock" && canOperateDocuments && (
                  <div className="space-y-2 rounded-md border border-border bg-subtle/40 p-3">
                    <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-muted-foreground">
                      <Sparkles className="h-3.5 w-3.5 text-primary" />
                      จำลองอัปโหลดตัวอย่างทันที (Mock Mode)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11.5px]"
                        disabled={isUploading}
                        onClick={() => void handleDemoUpload("receipt2p")}
                      >
                        + ใบเสร็จ 2 หน้า (Local CPU FIFO)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11.5px]"
                        disabled={isUploading}
                        onClick={() => void handleDemoUpload("limit6p")}
                      >
                        + สัญญา 6 หน้า (ทดสอบเกิน 5 หน้า)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11.5px]"
                        disabled={isUploading}
                        onClick={() => void handleDemoUpload("parseErr")}
                      >
                        + ใบเสร็จเบลอ (Parse Error)
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* Dual-Lane Live Queue Monitor */}
        <div className="space-y-4 lg:col-span-7">
          {/* Lane 1: Local CPU Single-Queue FIFO */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-primary" />
                  <CardTitle>Local CPU Single-Queue (FIFO · Concurrency = 1)</CardTitle>
                </div>
                <Badge variant="default" className="font-mono tabular-nums">
                  {localCpuActiveJobs.length} งานในคิว
                </Badge>
              </div>
              <CardDescription>
                รันทีละ 1 งานตามลำดับเพื่อคุม RAM ≤ 16 GB (Stage 1: OpenThaiOCR ~2.1s/หน้า
                → Stage 2: Qwen2.5:3b ~60-85s/หน้า)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {isLoading ? (
                <Skeleton className="h-24" />
              ) : localCpuActiveJobs.length === 0 ? (
                <div className="rounded-md border border-dashed border-border bg-subtle/40 p-5 text-center text-xs text-muted-foreground">
                  คิว Local CPU ว่างอยู่ — อัปโหลดเอกสารหรือกดปุ่มจำลองด้านซ้ายเพื่อทดสอบคิว FIFO
                </div>
              ) : (
                localCpuActiveJobs.map((job) => {
                  const canCancel = canCancelJob(job.requestedByActor);
                  const liveMs = computeLiveElapsedMs(job);
                  const pct = estimateStageProgress(job);
                  return (
                    <div
                      key={job.jobId}
                      className={`rounded-lg border p-3.5 ${
                        job.status === "PROCESSING"
                          ? "border-primary/40 bg-brand-soft/40"
                          : "border-border bg-surface"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {job.status === "QUEUED" && job.queuePosition !== null ? (
                              <Badge variant="warning" className="font-mono">
                                Queued #{job.queuePosition}
                              </Badge>
                            ) : (
                              <Badge variant="solid" className="gap-1">
                                <Activity className="h-3 w-3 animate-pulse" />
                                Processing
                              </Badge>
                            )}
                            <span className="truncate font-semibold text-foreground">
                              {job.documentFileName ?? job.documentId}
                            </span>
                            <Badge variant="outline" className="text-[11px]">
                              {job.processingMode}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {progressStageLabel(job.progressStage)} · หน้า{" "}
                            <span className="font-mono tabular-nums">
                              {job.currentPage}/{job.totalPages}
                            </span>{" "}
                            · ส่งโดย{" "}
                            <span className="font-mono">
                              {job.requestedByActor}
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {job.status === "PROCESSING" && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1 font-mono text-xs font-semibold tabular-nums text-foreground">
                              <Clock className="h-3.5 w-3.5 text-primary" />
                              {formatDurationMs(liveMs)}
                            </span>
                          )}

                          {canOperateDocuments &&
                            (job.status === "QUEUED" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!canCancel || busyJobId === job.jobId}
                                title={
                                  canCancel
                                    ? "ยกเลิกงานออกจากคิวทันที"
                                    : "Operator ยกเลิกได้เฉพาะงานของตนเองเท่านั้น"
                                }
                                onClick={() => void handleCancelJob(job.jobId)}
                              >
                                Cancel
                              </Button>
                            ) : (
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={
                                      !canCancel ||
                                      job.cancelRequested ||
                                      busyJobId === job.jobId
                                    }
                                    title={
                                      canCancel
                                        ? "ส่งคำขอยกเลิกแบบ Best-Effort"
                                        : "Operator ยกเลิกได้เฉพาะงานของตนเองเท่านั้น"
                                    }
                                  >
                                    {job.cancelRequested
                                      ? "กำลังยกเลิก..."
                                      : "Cancel"}
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>
                                      ยืนยันยกเลิกงานที่กำลังประมวลผล?
                                    </AlertDialogTitle>
                                    <AlertDialogDescription>
                                      ระบบจะส่งสัญญาณหยุดแบบ Best-Effort และคืน Slot คิวให้ลำดับถัดไปทันที
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>กลับ</AlertDialogCancel>
                                    <AlertDialogAction
                                      onClick={() =>
                                        void handleCancelJob(job.jobId)
                                      }
                                    >
                                      ยืนยันยกเลิก
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            ))}
                        </div>
                      </div>

                      {job.status === "PROCESSING" && (
                        <div className="mt-3 space-y-1.5">
                          <Progress value={pct} />
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                            <span
                              className={
                                job.progressStage === "OCR_RUNNING"
                                  ? "font-semibold text-primary"
                                  : "text-status-success"
                              }
                            >
                              1. OpenThaiOCR 2.2.1
                            </span>
                            <span
                              className={
                                job.progressStage === "LLM_RUNNING" ||
                                job.progressStage === "LLM_BOOTING"
                                  ? "font-semibold text-primary"
                                  : ""
                              }
                            >
                              2. Qwen2.5:3b Structured JSON
                            </span>
                            <span>3. Needs Review</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Lane 2: Mock Foundry Independent Queue + Failed Jobs Retry */}
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <FlaskConical className="h-4 w-4 text-status-info" />
                    <CardTitle className="text-sm">
                      Foundry Independent Lane
                    </CardTitle>
                  </div>
                  <Badge variant="info" className="font-mono">
                    {foundryActiveJobs.length}
                  </Badge>
                </div>
                <CardDescription>
                  ทำงานขนานแยกจาก Local CPU (ไม่รอคิวเดี่ยว)
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {foundryActiveJobs.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                    ไม่มีงานกำลังรันบน Foundry Lane
                  </p>
                ) : (
                  foundryActiveJobs.map((job) => (
                    <div
                      key={job.jobId}
                      className="rounded-md border border-status-info/30 bg-status-info-soft/50 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">
                          {job.documentFileName ?? job.documentId}
                        </span>
                        <Badge variant="info">{job.processingMode}</Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {progressStageLabel(job.progressStage)} ·{" "}
                        <span className="font-mono tabular-nums">
                          {formatDurationMs(computeLiveElapsedMs(job))}
                        </span>
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm">
                    งานที่ล้มเหลว / ถูกยกเลิก (Retry)
                  </CardTitle>
                  <Badge
                    variant={
                      failedOrCancelledJobs.length > 0 ? "danger" : "secondary"
                    }
                    className="font-mono"
                  >
                    {failedOrCancelledJobs.length}
                  </Badge>
                </div>
                <CardDescription>
                  คืน Slot คิวอัตโนมัติและกด Retry หรือสลับ Provider ได้ทันที
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {failedOrCancelledJobs.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                    ไม่มีงาน Failed หรือ Cancelled
                  </p>
                ) : (
                  failedOrCancelledJobs.map((job) => {
                    const meta = jobStatusMeta(job.status);
                    return (
                      <div
                        key={job.jobId}
                        className="rounded-md border border-border bg-subtle/30 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">
                            {job.documentFileName ?? job.documentId}
                          </span>
                          <Badge variant={meta.tone}>{meta.label}</Badge>
                        </div>
                        {job.errorMessage && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-status-danger">
                            {job.errorCode ? `[${job.errorCode}] ` : ""}
                            {job.errorMessage}
                          </p>
                        )}
                        {canOperateDocuments && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              disabled={busyJobId === job.jobId}
                              onClick={() => void handleRetryJob(job, false)}
                            >
                              <RotateCcw className="h-3 w-3" />
                              Retry ({providerLabel(job.providerType)})
                            </Button>
                            {job.providerType === "LOCAL_CPU" && (
                              <Button
                                size="sm"
                                variant="secondary"
                                className="h-7 text-[11px]"
                                disabled={busyJobId === job.jobId}
                                onClick={() => void handleRetryJob(job, true)}
                              >
                                Retry ด้วย Mock Foundry
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      {/* Documents List Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>รายการเอกสารใน Workspace ({filteredDocuments.length})</CardTitle>
              <CardDescription>
                คลิกเปิดหน้า Split-View Review (Mode A), Cross-Run Compare (Mode B)
                หรือ Audit Timeline ของแต่ละเอกสาร
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-52">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  className="h-8 pl-8 text-xs"
                  placeholder="ค้นหาชื่อไฟล์หรือประเภท..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <Select
                value={filterDocTypeId}
                onValueChange={setFilterDocTypeId}
              >
                <SelectTrigger className="h-8 w-36 text-xs" aria-label="กรองประเภทเอกสาร">
                  <SelectValue placeholder="ทุกประเภท" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">ทุกประเภทเอกสาร</SelectItem>
                  {docTypes.map((dt) => (
                    <SelectItem
                      key={dt.documentTypeId}
                      value={dt.documentTypeId}
                    >
                      {dt.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={filterReviewStatus}
                onValueChange={setFilterReviewStatus}
              >
                <SelectTrigger className="h-8 w-36 text-xs" aria-label="กรองสถานะตรวจสอบ">
                  <SelectValue placeholder="ทุกสถานะ" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">ทุกสถานะ</SelectItem>
                  <SelectItem value="PENDING_EXTRACTION">รอการสกัด</SelectItem>
                  <SelectItem value="NEEDS_REVIEW">รอตรวจและแก้ไข</SelectItem>
                  <SelectItem value="APPROVED">อนุมัติแล้ว</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-subtle/40 p-8 text-center text-xs text-muted-foreground">
              ไม่พบเอกสารที่ตรงกับเงื่อนไขการค้นหา
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>เอกสาร</TableHead>
                  <TableHead>สถานะตรวจสอบ</TableHead>
                  <TableHead>งานล่าสุด / รัน</TableHead>
                  <TableHead>ปลายทาง (DB / Excel)</TableHead>
                  <TableHead className="text-right">การทำงาน</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDocuments.map((doc) => {
                  const revMeta = reviewStatusMeta(doc.reviewStatus);
                  const jobMeta = doc.latestJob
                    ? jobStatusMeta(doc.latestJob.status)
                    : null;
                  const dbMeta = dbSyncStatusMeta(doc.dbSyncStatus);
                  const exMeta = exportStatusMeta(doc.exportStatus);

                  return (
                    <TableRow key={doc.documentId}>
                      <TableCell>
                        <div className="flex items-start gap-2.5">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                          <div className="min-w-0">
                            <Link
                              href={`/documents/${doc.documentId}/review`}
                              className="font-semibold text-foreground hover:text-primary hover:underline"
                            >
                              {doc.originalFileName}
                            </Link>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                              <Badge variant="outline" className="text-[10.5px]">
                                {doc.documentTypeName}
                              </Badge>
                              <span className="font-mono tabular-nums">
                                {doc.pageCount} หน้า · {formatBytes(doc.fileSizeBytes)}
                              </span>
                              <span>· {formatDateTimeTh(doc.createdAt)}</span>
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Badge variant={revMeta.tone}>{revMeta.label}</Badge>
                          {doc.hasUnapprovedDraft && (
                            <span className="text-[11px] text-status-warning">
                              มี Draft รอ Approve
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex flex-col items-start gap-1 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {jobMeta && (
                              <Badge variant={jobMeta.tone}>{jobMeta.label}</Badge>
                            )}
                            {doc.latestJob && (
                              <Badge
                                variant={providerBadgeTone(
                                  doc.latestJob.providerType
                                )}
                              >
                                {providerLabel(doc.latestJob.providerType)} ·{" "}
                                {doc.latestJob.processingMode}
                              </Badge>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {doc.runCount} Run(s)
                            {doc.latestJob?.elapsedMs
                              ? ` · ${formatDurationMs(doc.latestJob.elapsedMs)}`
                              : ""}
                          </span>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={dbMeta.tone}>{dbMeta.label}</Badge>
                          <Badge variant={exMeta.tone}>{exMeta.label}</Badge>
                        </div>
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button asChild size="sm" variant="default">
                            <Link href={`/documents/${doc.documentId}/review`}>
                              <FileCheck2 className="h-3.5 w-3.5" />
                              Review
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          </Button>
                          <Button
                            asChild
                            size="sm"
                            variant={doc.runCount >= 2 ? "secondary" : "outline"}
                            title="เทียบผลข้ามรัน (Compare Mode B)"
                          >
                            <Link href={`/documents/${doc.documentId}/compare`}>
                              <GitCompareArrows className="h-3.5 w-3.5" />
                              Compare
                            </Link>
                          </Button>
                          <Button
                            asChild
                            size="sm"
                            variant="ghost"
                            title="ประวัติและ Audit Timeline"
                          >
                            <Link href={`/documents/${doc.documentId}/history`}>
                              <History className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
