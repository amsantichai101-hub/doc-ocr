"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  GitCompareArrows,
  History,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import {
  isDocOcrApiError,
  MOCK_SCENARIOS,
  type DocumentDetailDto,
  type ExtractedDataMap,
  type ExtractedLineItem,
  type ExtractionRunDetailDto,
  type JsonPrimitive,
  type LineItemsFieldDefinition,
  type MockScenario,
  type ProcessingMode,
  type ProviderType,
  type ScalarFieldDefinition,
} from "@/lib/contracts";
import { validateExtractedData } from "@/lib/api";
import { useWorkspace } from "@/providers/workspace-context";
import { RoleGuardBanner } from "@/features/shared/role-banner";
import {
  exportStatusMeta,
  formatDateTimeTh,
  formatDurationMs,
  providerBadgeTone,
  providerLabel,
  reviewStatusMeta,
  triggerBlobDownload,
} from "@/features/shared/format";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function buildEmptyDataFromSchema(
  fields: DocumentDetailDto["documentTypeVersion"]["schema"]["fields"]
): ExtractedDataMap {
  const map: ExtractedDataMap = {};
  for (const field of fields) {
    if (field.dataType === "line_items") {
      map[field.fieldKey] = [];
    } else if (field.dataType === "boolean") {
      map[field.fieldKey] = false;
    } else {
      map[field.fieldKey] = null;
    }
  }
  return map;
}

export function DocumentReviewScreen({ documentId }: { documentId: string }) {
  const {
    apiClient,
    apiMode,
    actorContext,
    canOperateDocuments,
    refreshWorkspaceState,
  } = useWorkspace();

  const [detail, setDetail] = React.useState<DocumentDetailDto | null>(null);
  const [selectedRunId, setSelectedRunId] = React.useState<string>("");
  const [selectedRun, setSelectedRun] =
    React.useState<ExtractionRunDetailDto | null>(null);
  const [formData, setFormData] = React.useState<ExtractedDataMap>({});
  const [activeFieldLabel, setActiveFieldLabel] = React.useState<string | null>(
    null
  );
  const [rightTab, setRightTab] = React.useState<string>("form");
  const [mobilePane, setMobilePane] = React.useState<"viewer" | "form">("form");

  // Document viewer state (blob URL managed with cleanup)
  const [fileUrl, setFileUrl] = React.useState<string | null>(null);
  const [fileContentType, setFileContentType] = React.useState<string>("");
  const [zoom, setZoom] = React.useState<number>(100);
  const [currentPage, setCurrentPage] = React.useState<number>(1);
  const [pan, setPan] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panDragRef = React.useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ dragging: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  // Loading & busy states
  const [isLoading, setIsLoading] = React.useState(true);
  const [notFoundError, setNotFoundError] = React.useState<string | null>(null);
  const [isSavingDraft, setIsSavingDraft] = React.useState(false);
  const [isApproving, setIsApproving] = React.useState(false);
  const [isExporting, setIsExporting] = React.useState(false);
  const [isCommittingDb, setIsCommittingDb] = React.useState(false);

  // Re-run dialog state
  const [rerunOpen, setRerunOpen] = React.useState(false);
  const [rerunProvider, setRerunProvider] =
    React.useState<ProviderType>("MOCK_FOUNDRY");
  const [rerunMode, setRerunMode] = React.useState<ProcessingMode>("VISION");
  const [rerunScenario, setRerunScenario] =
    React.useState<MockScenario>("SUCCESS");
  const [isTriggeringRun, setIsTriggeringRun] = React.useState(false);

  const loadDocumentAndRun = React.useCallback(
    async (preserveFormData = false) => {
      setNotFoundError(null);
      try {
        const docDetail = await apiClient.getDocument(actorContext, documentId);
        setDetail(docDetail);

        const latestRunId = docDetail.runsSummary[0]?.runId ?? "";
        const targetRunId =
          selectedRunId &&
          docDetail.runsSummary.some((r) => r.runId === selectedRunId)
            ? selectedRunId
            : latestRunId;
        setSelectedRunId(targetRunId);

        let runDetail: ExtractionRunDetailDto | null = null;
        if (targetRunId) {
          runDetail = await apiClient.getRun(
            actorContext,
            documentId,
            targetRunId
          );
          setSelectedRun(runDetail);
        } else {
          setSelectedRun(null);
        }

        if (!preserveFormData) {
          if (docDetail.currentRevision?.data) {
            setFormData(structuredClone(docDetail.currentRevision.data));
          } else if (runDetail?.extractedData) {
            setFormData(structuredClone(runDetail.extractedData));
          } else {
            setFormData(
              buildEmptyDataFromSchema(
                docDetail.documentTypeVersion.schema.fields
              )
            );
          }

          if (runDetail?.runStatus === "PARSE_ERROR" && !docDetail.currentRevision) {
            setRightTab("raw");
          }
        }
      } catch (err) {
        const msg = isDocOcrApiError(err)
          ? err.problem.detail
          : "ไม่พบข้อมูลเอกสาร";
        setNotFoundError(msg);
      } finally {
        setIsLoading(false);
      }
    },
    [apiClient, actorContext, documentId, selectedRunId]
  );

  React.useEffect(() => {
    setIsLoading(true);
    void loadDocumentAndRun(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorContext.workspaceId, documentId]);

  // Fetch document binary via fetchDocumentFile() -> ObjectURL with cleanup
  React.useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    apiClient
      .fetchDocumentFile(actorContext, documentId)
      .then((downloaded) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(downloaded.blob);
        setFileUrl(createdUrl);
        setFileContentType(downloaded.contentType);
      })
      .catch(() => {
        if (active) setFileUrl(null);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [apiClient, actorContext, documentId]);

  // Subscribe to document-scoped job stream (for Re-run completion)
  React.useEffect(() => {
    const unsubscribe = apiClient.subscribeJobStream(actorContext, {
      documentId,
      onEvent: (evt) => {
        if (evt.event === "job.completed") {
          toast.success(
            `Re-run (${providerLabel(evt.data.providerType)} · ${evt.data.processingMode}) เสร็จสิ้นแล้ว`
          );
          void loadDocumentAndRun(true);
        } else if (evt.event === "job.failed") {
          toast.error(
            `Re-run ล้มเหลว: ${evt.data.errorMessage ?? evt.data.errorCode ?? "Unknown error"}`
          );
          void loadDocumentAndRun(true);
        }
      },
    });
    return unsubscribe;
  }, [apiClient, actorContext, documentId, loadDocumentAndRun]);

  async function handleSelectRun(runId: string) {
    setSelectedRunId(runId);
    try {
      const run = await apiClient.getRun(actorContext, documentId, runId);
      setSelectedRun(run);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "โหลดข้อมูล Run ไม่สำเร็จ"
      );
    }
  }

  function handleLoadRunIntoForm() {
    if (!selectedRun?.extractedData || !canOperateDocuments) return;
    setFormData(structuredClone(selectedRun.extractedData));
    setRightTab("form");
    toast.success(`โหลดข้อมูลจาก Run #${selectedRun.runNumber} เข้าฟอร์มแล้ว`);
  }

  const validation = React.useMemo(() => {
    if (!detail) return { isValid: false, errors: [] };
    return validateExtractedData(detail.documentTypeVersion.schema, formData);
  }, [detail, formData]);

  const errorsByPath = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const err of validation.errors) {
      if (!map.has(err.path)) {
        map.set(err.path, err.message);
      }
    }
    return map;
  }, [validation.errors]);

  const handleSaveDraft = React.useCallback(async () => {
    if (!canOperateDocuments || !detail) return;
    setIsSavingDraft(true);
    try {
      const res = await apiClient.saveDraft(actorContext, documentId, {
        data: formData,
        baseRevisionId: detail.currentRevision?.revisionId ?? null,
        rowVersion: detail.document.rowVersion,
      });
      toast.success(
        `บันทึก Draft Rev #${res.revision.revisionNumber} แล้ว (ลง Audit field_edited)`
      );
      await loadDocumentAndRun(true);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "บันทึก Draft ไม่สำเร็จ"
      );
    } finally {
      setIsSavingDraft(false);
    }
  }, [
    apiClient,
    actorContext,
    canOperateDocuments,
    detail,
    documentId,
    formData,
    loadDocumentAndRun,
  ]);

  const handleApprove = React.useCallback(async () => {
    if (!canOperateDocuments || !detail || !validation.isValid) return;
    setIsApproving(true);
    try {
      const res = await apiClient.approveDocument(
        actorContext,
        documentId,
        {
          data: formData,
          sourceRunId: selectedRun?.runId ?? null,
          rowVersion: detail.document.rowVersion,
          commitDbIfEnabled: true,
        },
        { idempotencyKey: crypto.randomUUID() }
      );
      toast.success(
        res.dbCommit
          ? `อนุมัติ Rev #${res.approvedRevision.revisionNumber} และบันทึก Dynamic JSON DB (v${res.dbCommit.commitVersion}) แล้ว`
          : `อนุมัติเอกสาร Rev #${res.approvedRevision.revisionNumber} เรียบร้อยแล้ว`
      );
      if (res.exportStatus === "STALE") {
        toast.warning(
          "ไฟล์ Excel ที่เคย Export ไว้ล้าสมัยแล้ว กรุณากด Export Excel เวอร์ชันล่าสุด"
        );
      }
      await loadDocumentAndRun(true);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "อนุมัติเอกสารไม่สำเร็จ"
      );
    } finally {
      setIsApproving(false);
    }
  }, [
    apiClient,
    actorContext,
    canOperateDocuments,
    detail,
    documentId,
    formData,
    loadDocumentAndRun,
    selectedRun?.runId,
    validation.isValid,
  ]);

  async function handleCommitDb() {
    if (!canOperateDocuments || !detail) return;
    setIsCommittingDb(true);
    try {
      const res = await apiClient.commitDb(actorContext, documentId, {
        idempotencyKey: crypto.randomUUID(),
      });
      toast.success(
        res.alreadyUpToDate
          ? `Dynamic JSON DB เป็นเวอร์ชันล่าสุดอยู่แล้ว (v${res.commitVersion})`
          : `บันทึก Dynamic JSON DB สำเร็จ (v${res.commitVersion})`
      );
      await loadDocumentAndRun(true);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "บันทึก DB ไม่สำเร็จ"
      );
    } finally {
      setIsCommittingDb(false);
    }
  }

  async function handleExportExcel() {
    if (!canOperateDocuments || !detail) return;
    setIsExporting(true);
    try {
      const artifact = await apiClient.exportExcel(actorContext, documentId, {
        idempotencyKey: crypto.randomUUID(),
      });
      const file = await apiClient.downloadExport(
        actorContext,
        artifact.exportId
      );
      triggerBlobDownload(file);
      toast.success(`ส่งออกและดาวน์โหลด ${artifact.fileName} เรียบร้อยแล้ว`);
      await loadDocumentAndRun(true);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "ส่งออก Excel ไม่สำเร็จ"
      );
    } finally {
      setIsExporting(false);
    }
  }

  async function handleDownloadLatestExport() {
    if (!detail?.latestExport) return;
    try {
      const file = await apiClient.downloadExport(
        actorContext,
        detail.latestExport.exportId
      );
      triggerBlobDownload(file);
      toast.success(`ดาวน์โหลด ${file.fileName} แล้ว`);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "ดาวน์โหลดไฟล์ไม่สำเร็จ"
      );
    }
  }

  async function handleTriggerRerun() {
    if (!canOperateDocuments || !detail) return;
    if (rerunProvider === "LOCAL_CPU" && rerunMode === "VISION") {
      toast.error("LOCAL_CPU ไม่รองรับโหมด VISION (BR-09)");
      return;
    }
    setIsTriggeringRun(true);
    try {
      await apiClient.triggerRun(
        actorContext,
        documentId,
        {
          providerType: rerunProvider,
          processingMode: rerunMode,
          mockScenario: apiMode === "mock" ? rerunScenario : undefined,
        },
        { idempotencyKey: crypto.randomUUID() }
      );
      setRerunOpen(false);
      toast.success(
        `ส่งคำสั่ง Re-run (${providerLabel(rerunProvider)} · ${rerunMode}) เข้าคิวแล้ว`
      );
      await loadDocumentAndRun(true);
      await refreshWorkspaceState();
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "สั่ง Re-run ไม่สำเร็จ"
      );
    } finally {
      setIsTriggeringRun(false);
    }
  }

  // Keyboard shortcuts (design/ux-flows-and-ia.md Section 6)
  React.useEffect(() => {
    const pageCount = detail?.document.pageCount ?? 1;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (canOperateDocuments && !isSavingDraft) void handleSaveDraft();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (canOperateDocuments && validation.isValid && !isApproving) {
          void handleApprove();
        }
        return;
      }
      if (inInput) return;

      if (e.key === "[") {
        setCurrentPage((p) => Math.max(1, p - 1));
      } else if (e.key === "]") {
        setCurrentPage((p) => Math.min(pageCount, p + 1));
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(200, z + 15));
      } else if (e.key === "-") {
        setZoom((z) => Math.max(50, z - 15));
      } else if (e.key === "0") {
        setZoom(100);
        setPan({ x: 0, y: 0 });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    canOperateDocuments,
    detail?.document.pageCount,
    handleApprove,
    handleSaveDraft,
    isApproving,
    isSavingDraft,
    validation.isValid,
  ]);

  function updateScalarField(fieldKey: string, value: JsonPrimitive) {
    setFormData((prev) => ({ ...prev, [fieldKey]: value }));
  }

  function updateLineItemCell(
    arrayKey: string,
    rowIdx: number,
    colKey: string,
    value: JsonPrimitive
  ) {
    setFormData((prev) => {
      const existing = Array.isArray(prev[arrayKey])
        ? [...(prev[arrayKey] as ExtractedLineItem[])]
        : [];
      const row = { ...(existing[rowIdx] ?? {}), [colKey]: value };
      existing[rowIdx] = row;
      return { ...prev, [arrayKey]: existing };
    });
  }

  function addLineItemRow(field: LineItemsFieldDefinition) {
    const newRow: ExtractedLineItem = {};
    for (const sub of field.itemFields) {
      newRow[sub.fieldKey] = sub.dataType === "boolean" ? false : null;
    }
    setFormData((prev) => {
      const existing = Array.isArray(prev[field.fieldKey])
        ? [...(prev[field.fieldKey] as ExtractedLineItem[])]
        : [];
      existing.push(newRow);
      return { ...prev, [field.fieldKey]: existing };
    });
  }

  function removeLineItemRow(arrayKey: string, rowIdx: number) {
    setFormData((prev) => {
      const existing = Array.isArray(prev[arrayKey])
        ? (prev[arrayKey] as ExtractedLineItem[]).filter((_, i) => i !== rowIdx)
        : [];
      return { ...prev, [arrayKey]: existing };
    });
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`คัดลอก ${label} แล้ว`);
    } catch {
      toast.error("ไม่สามารถคัดลอกลงคลิปบอร์ดได้");
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-[560px]" />
          <Skeleton className="h-[560px]" />
        </div>
      </div>
    );
  }

  if (notFoundError || !detail) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-12 text-center">
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>ไม่พบเอกสารที่ต้องการตรวจสอบ</AlertTitle>
          <AlertDescription>{notFoundError ?? "เอกสารไม่พร้อมใช้งาน"}</AlertDescription>
        </Alert>
        <Button asChild variant="outline">
          <Link href="/queue">
            <ArrowLeft className="h-4 w-4" />
            กลับไปหน้าคิวเอกสาร
          </Link>
        </Button>
      </div>
    );
  }

  const revMeta = reviewStatusMeta(detail.document.reviewStatus);
  const expMeta = exportStatusMeta(detail.exportStatus);
  const isRerunVisionBlocked =
    rerunProvider === "LOCAL_CPU" && rerunMode === "VISION";
  const pageCount = detail.document.pageCount;

  const viewerPane = (
    <Card className="flex h-[calc(100vh-14.5rem)] min-h-[540px] flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-subtle/60 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7"
            onClick={() => setZoom((z) => Math.max(50, z - 15))}
            aria-label="ซูมออก"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="w-12 text-center font-mono text-xs font-semibold tabular-nums">
            {zoom}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7"
            onClick={() => setZoom((z) => Math.min(200, z + 15))}
            aria-label="ซูมเข้า"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              setZoom(100);
              setPan({ x: 0, y: 0 });
            }}
          >
            <RotateCcw className="h-3 w-3" />
            รีเซ็ต
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7"
            disabled={currentPage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            aria-label="หน้าก่อนหน้า"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="font-mono text-xs tabular-nums">
            หน้า {currentPage} / {pageCount}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7"
            disabled={currentPage >= pageCount}
            onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
            aria-label="หน้าถัดไป"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {activeFieldLabel && (
        <div className="flex items-center justify-between border-b border-border bg-brand-soft/60 px-3 py-1.5 text-xs text-brand-soft-foreground">
          <span>กำลังตรวจฟิลด์: {activeFieldLabel}</span>
          <span className="font-mono text-[11px] opacity-80">
            ลากภาพเพื่อเลื่อน (Pan) · ปุ่ม [ ] เปลี่ยนหน้า
          </span>
        </div>
      )}

      <div
        className="relative flex flex-1 cursor-grab items-start justify-center overflow-auto bg-subtle p-4 active:cursor-grabbing"
        onMouseDown={(e) => {
          panDragRef.current = {
            dragging: true,
            startX: e.clientX,
            startY: e.clientY,
            originX: pan.x,
            originY: pan.y,
          };
        }}
        onMouseMove={(e) => {
          if (!panDragRef.current.dragging) return;
          setPan({
            x: panDragRef.current.originX + (e.clientX - panDragRef.current.startX),
            y: panDragRef.current.originY + (e.clientY - panDragRef.current.startY),
          });
        }}
        onMouseUp={() => {
          panDragRef.current.dragging = false;
        }}
        onMouseLeave={() => {
          panDragRef.current.dragging = false;
        }}
      >
        {!fileUrl ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            กำลังโหลดภาพต้นฉบับเอกสาร...
          </div>
        ) : fileContentType === "application/pdf" ? (
          <iframe
            src={`${fileUrl}#page=${currentPage}`}
            title={detail.document.originalFileName}
            className="h-full w-full rounded border border-border bg-surface"
          />
        ) : (
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})`,
              transformOrigin: "top center",
            }}
            className="relative transition-transform duration-75"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={fileUrl}
              alt={`${detail.document.originalFileName} หน้า ${currentPage}`}
              draggable={false}
              className="max-w-full rounded border border-border bg-surface shadow-sm"
            />
            {pageCount > 1 && (
              <Badge
                variant="solid"
                className="pointer-events-none absolute right-3 top-3 font-mono"
              >
                Page {currentPage} of {pageCount}
              </Badge>
            )}
          </div>
        )}
      </div>
    </Card>
  );

  const editorPane = (
    <Card className="flex h-[calc(100vh-14.5rem)] min-h-[540px] flex-col overflow-hidden">
      {/* Run Metadata Strip (strictly from ExtractionRun, NEVER workspace current config) */}
      <div className="space-y-2 border-b border-border bg-subtle/40 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Label className="text-xs font-semibold">ผลรันอ้างอิง:</Label>
            {detail.runsSummary.length === 0 ? (
              <Badge variant="secondary">ยังไม่มีผลรัน</Badge>
            ) : (
              <Select value={selectedRunId} onValueChange={(id) => void handleSelectRun(id)}>
                <SelectTrigger className="h-8 w-64 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {detail.runsSummary.map((r) => (
                    <SelectItem key={r.runId} value={r.runId}>
                      Run #{r.runNumber} · {providerLabel(r.providerType)} (
                      {r.processingMode}) — {r.runStatus}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {selectedRun?.extractedData && canOperateDocuments && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={handleLoadRunIntoForm}
            >
              โหลดค่าจาก Run #{selectedRun.runNumber}
            </Button>
          )}
        </div>

        {selectedRun && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <Badge variant={providerBadgeTone(selectedRun.providerType)}>
              {providerLabel(selectedRun.providerType)} · {selectedRun.processingMode}
            </Badge>
            {selectedRun.ocrModel && (
              <span className="rounded bg-surface px-1.5 py-0.5 font-mono">
                OCR: {selectedRun.ocrModel}
              </span>
            )}
            {selectedRun.llmOrVisionModel && (
              <span className="rounded bg-surface px-1.5 py-0.5 font-mono">
                Model: {selectedRun.llmOrVisionModel}
              </span>
            )}
            <span className="font-mono tabular-nums">
              ⏱ {formatDurationMs(selectedRun.totalDurationMs)}
            </span>
            <span>· {formatDateTimeTh(selectedRun.createdAt)}</span>
          </div>
        )}
      </div>

      {/* Parse Error Fallback Alert */}
      {selectedRun?.runStatus === "PARSE_ERROR" && (
        <div className="border-b border-border px-4 py-2.5">
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>
              Parse Error — โมเดลคืน JSON ไม่สมบูรณ์ (เก็บ Raw Output ไว้ครบแล้ว)
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11.5px]">
                {selectedRun.parseErrorMessage}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setRightTab("raw")}
              >
                ดู Raw Output Fallback
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      )}

      {/* BR-16 Validation Gate Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs">
        {validation.isValid ? (
          <span className="flex items-center gap-1.5 font-semibold text-status-success">
            <CheckCircle2 className="h-4 w-4" />
            Validation Gate ผ่านครบทุกฟิลด์ — พร้อมกด Approve & Save (BR-16)
          </span>
        ) : (
          <span className="flex items-center gap-1.5 font-semibold text-status-danger">
            <XCircle className="h-4 w-4" />
            พบฟิลด์บังคับว่างหรือผิดชนิด {validation.errors.length} รายการ (ล็อกปุ่ม Approve
            แต่กด Save Draft ได้)
          </span>
        )}
        <span className="font-mono text-[11px] text-muted-foreground">
          {detail.currentRevision
            ? `Rev #${detail.currentRevision.revisionNumber} (${detail.currentRevision.revisionKind})`
            : "ยังไม่มี Revision"}
        </span>
      </div>

      {/* Tabs: Form / JSON Preview / Raw Output */}
      <Tabs
        value={rightTab}
        onValueChange={setRightTab}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="border-b border-border px-4 pt-2">
          <TabsList>
            <TabsTrigger value="form">แบบฟอร์มแก้ไข</TabsTrigger>
            <TabsTrigger value="json">JSON Preview</TabsTrigger>
            <TabsTrigger value="raw">
              Raw Output
              {selectedRun?.runStatus === "PARSE_ERROR" && (
                <Badge variant="danger" className="ml-1.5 px-1.5 py-0 text-[10px]">
                  Parse Error
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Form Tab */}
        <TabsContent
          value="form"
          className="mt-0 flex-1 space-y-4 overflow-y-auto p-4"
        >
          {detail.documentTypeVersion.schema.fields.map((field) => {
            if (field.dataType === "line_items") {
              const rows = Array.isArray(formData[field.fieldKey])
                ? (formData[field.fieldKey] as ExtractedLineItem[])
                : [];
              const tableError = errorsByPath.get(field.fieldKey);
              return (
                <div
                  key={field.fieldKey}
                  className="space-y-2 rounded-lg border border-border bg-subtle/20 p-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-xs font-semibold">
                        {field.label}
                        {field.required && (
                          <span className="ml-1 text-status-danger">*</span>
                        )}
                      </Label>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {field.fieldKey} ({rows.length} แถว)
                      </p>
                    </div>
                    {canOperateDocuments && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => addLineItemRow(field)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        เพิ่มแถว
                      </Button>
                    )}
                  </div>

                  {tableError && (
                    <p className="text-xs font-medium text-status-danger">
                      {tableError}
                    </p>
                  )}

                  <Table>
                    <TableHeader>
                      <TableRow>
                        {field.itemFields.map((sub) => (
                          <TableHead key={sub.fieldKey} className="text-xs">
                            {sub.label}
                            {sub.required && (
                              <span className="ml-0.5 text-status-danger">*</span>
                            )}
                          </TableHead>
                        ))}
                        {canOperateDocuments && <TableHead className="w-10" />}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={
                              field.itemFields.length +
                              (canOperateDocuments ? 1 : 0)
                            }
                            className="text-center text-xs text-muted-foreground"
                          >
                            ยังไม่มีรายการสินค้า/บริการ
                          </TableCell>
                        </TableRow>
                      ) : (
                        rows.map((row, rowIdx) => (
                          <TableRow key={rowIdx}>
                            {field.itemFields.map((sub: ScalarFieldDefinition) => {
                              const cellPath = `${field.fieldKey}[${rowIdx}].${sub.fieldKey}`;
                              const cellErr = errorsByPath.get(cellPath);
                              const cellVal = row[sub.fieldKey];
                              return (
                                <TableCell key={sub.fieldKey} className="p-1.5">
                                  <Input
                                    type={
                                      sub.dataType === "number" ? "number" : "text"
                                    }
                                    step={
                                      sub.dataType === "number" ? "any" : undefined
                                    }
                                    disabled={!canOperateDocuments}
                                    aria-invalid={Boolean(cellErr)}
                                    className={`h-8 text-xs ${
                                      sub.dataType === "number"
                                        ? "font-mono tabular-nums"
                                        : ""
                                    } ${cellErr ? "border-status-danger bg-status-danger-soft/40" : ""}`}
                                    value={
                                      cellVal === null || cellVal === undefined
                                        ? ""
                                        : String(cellVal)
                                    }
                                    onFocus={() =>
                                      setActiveFieldLabel(
                                        `${field.label} #${rowIdx + 1} → ${sub.label}`
                                      )
                                    }
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      if (sub.dataType === "number") {
                                        const parsed =
                                          raw.trim() === ""
                                            ? null
                                            : Number(raw);
                                        updateLineItemCell(
                                          field.fieldKey,
                                          rowIdx,
                                          sub.fieldKey,
                                          parsed !== null && Number.isNaN(parsed)
                                            ? null
                                            : parsed
                                        );
                                      } else {
                                        updateLineItemCell(
                                          field.fieldKey,
                                          rowIdx,
                                          sub.fieldKey,
                                          raw
                                        );
                                      }
                                    }}
                                  />
                                  {cellErr && (
                                    <p className="mt-0.5 text-[10.5px] text-status-danger">
                                      {cellErr}
                                    </p>
                                  )}
                                </TableCell>
                              );
                            })}
                            {canOperateDocuments && (
                              <TableCell className="p-1.5 text-right">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground hover:text-status-danger"
                                  onClick={() =>
                                    removeLineItemRow(field.fieldKey, rowIdx)
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </TableCell>
                            )}
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              );
            }

            // Scalar Field
            const errMsg = errorsByPath.get(field.fieldKey);
            const rawVal = formData[field.fieldKey];
            const primitiveVal: JsonPrimitive = Array.isArray(rawVal)
              ? null
              : (rawVal ?? null);
            const errId = `err-${field.fieldKey}`;

            return (
              <div key={field.fieldKey} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`field-${field.fieldKey}`} className="text-xs">
                    {field.label}
                    {field.required && (
                      <span className="ml-1 text-status-danger">*</span>
                    )}
                  </Label>
                  <span className="font-mono text-[10.5px] text-muted-foreground">
                    {field.fieldKey} · {field.dataType}
                  </span>
                </div>

                {field.dataType === "boolean" ? (
                  <div className="flex items-center gap-2.5 pt-1">
                    <Switch
                      id={`field-${field.fieldKey}`}
                      checked={Boolean(primitiveVal)}
                      disabled={!canOperateDocuments}
                      onCheckedChange={(checked) =>
                        updateScalarField(field.fieldKey, checked)
                      }
                    />
                    <span className="text-xs text-muted-foreground">
                      {primitiveVal ? "ใช่ (true)" : "ไม่ใช่ (false)"}
                    </span>
                  </div>
                ) : (
                  <Input
                    id={`field-${field.fieldKey}`}
                    type={field.dataType === "number" ? "number" : "text"}
                    step={field.dataType === "number" ? "any" : undefined}
                    disabled={!canOperateDocuments}
                    aria-invalid={Boolean(errMsg)}
                    aria-describedby={errMsg ? errId : undefined}
                    placeholder={
                      field.dataType === "date"
                        ? "YYYY-MM-DD"
                        : (field.description ?? "")
                    }
                    className={`${
                      field.dataType === "number" || field.dataType === "date"
                        ? "font-mono tabular-nums"
                        : ""
                    } ${errMsg ? "border-status-danger bg-status-danger-soft/40" : ""}`}
                    value={
                      primitiveVal === null || primitiveVal === undefined
                        ? ""
                        : String(primitiveVal)
                    }
                    onFocus={() => setActiveFieldLabel(field.label)}
                    onChange={(e) => {
                      const nextStr = e.target.value;
                      if (field.dataType === "number") {
                        const num =
                          nextStr.trim() === "" ? null : Number(nextStr);
                        updateScalarField(
                          field.fieldKey,
                          num !== null && Number.isNaN(num) ? null : num
                        );
                      } else {
                        updateScalarField(field.fieldKey, nextStr);
                      }
                    }}
                  />
                )}

                {errMsg && (
                  <p id={errId} className="text-[11.5px] font-medium text-status-danger">
                    ✗ {errMsg}
                  </p>
                )}
              </div>
            );
          })}
        </TabsContent>

        {/* JSON Preview Tab */}
        <TabsContent
          value="json"
          className="mt-0 flex-1 overflow-y-auto p-4"
        >
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground">
              Structured JSON Payload ที่จะบันทึกเมื่อกด Approve & Save
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() =>
                void copyText(JSON.stringify(formData, null, 2), "JSON")
              }
            >
              <Copy className="h-3.5 w-3.5" />
              คัดลอก JSON
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-border bg-subtle/60 p-3.5 font-mono text-xs leading-relaxed text-foreground">
            {JSON.stringify(formData, null, 2)}
          </pre>
        </TabsContent>

        {/* Raw Output Fallback Tab */}
        <TabsContent
          value="raw"
          className="mt-0 flex-1 space-y-4 overflow-y-auto p-4"
        >
          {!selectedRun ? (
            <p className="text-xs text-muted-foreground">
              ยังไม่มี ExtractionRun สำหรับเอกสารนี้
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">
                    Raw Model Output (Run #{selectedRun.runNumber})
                  </p>
                  {selectedRun.rawModelOutput && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() =>
                        void copyText(
                          selectedRun.rawModelOutput ?? "",
                          "Raw Model Output"
                        )
                      }
                    >
                      <Copy className="h-3.5 w-3.5" />
                      คัดลอก Raw Output
                    </Button>
                  )}
                </div>
                <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-subtle/70 p-3 font-mono text-xs whitespace-pre-wrap">
                  {selectedRun.rawModelOutput ?? "— ไม่มี Raw Model Output"}
                </pre>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">
                    Stage 1: Raw OCR Text ({selectedRun.ocrModel ?? "N/A"})
                  </p>
                  {selectedRun.rawOcrText && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() =>
                        void copyText(selectedRun.rawOcrText ?? "", "Raw OCR Text")
                      }
                    >
                      <Copy className="h-3.5 w-3.5" />
                      คัดลอก OCR Text
                    </Button>
                  )}
                </div>
                <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-subtle/70 p-3 font-mono text-xs whitespace-pre-wrap">
                  {selectedRun.rawOcrText ?? "— โหมด Vision ไม่มีข้อความ Stage 1 OCR"}
                </pre>
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Footer Action Bar */}
      <Separator />
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canOperateDocuments || isSavingDraft}
            onClick={() => void handleSaveDraft()}
          >
            {isSavingDraft ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Draft
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={!canOperateDocuments || !validation.isValid || isApproving}
            onClick={() => void handleApprove()}
          >
            {isApproving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileCheck2 className="h-4 w-4" />
            )}
            Approve & Save
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {detail.destination.enableDynamicJsonDb &&
            detail.document.reviewStatus === "APPROVED" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canOperateDocuments || isCommittingDb}
                onClick={() => void handleCommitDb()}
              >
                {isCommittingDb ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Database className="h-4 w-4" />
                )}
                {detail.dbCommit
                  ? `Sync DB (v${detail.dbCommit.commitVersion})`
                  : "Commit DB"}
              </Button>
            )}

          {detail.destination.enableExcelExport && canOperateDocuments && (
            <Button
              type="button"
              variant={detail.exportStatus === "STALE" ? "default" : "secondary"}
              size="sm"
              disabled={
                detail.document.reviewStatus !== "APPROVED" || isExporting
              }
              onClick={() => void handleExportExcel()}
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" />
              )}
              {detail.exportStatus === "STALE"
                ? "Export Excel ล่าสุด"
                : "Export Excel"}
            </Button>
          )}

          {detail.latestExport && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleDownloadLatestExport()}
            >
              <Download className="h-4 w-4" />
              ดาวน์โหลด .xlsx (Rev #{detail.latestExport.revisionNumber})
            </Button>
          )}
        </div>
      </div>
    </Card>
  );

  return (
    <div className="space-y-4">
      {/* Top Action Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="h-7 px-2">
              <Link href="/queue">
                <ArrowLeft className="h-3.5 w-3.5" />
                คิวงาน
              </Link>
            </Button>
            <h1 className="truncate text-lg font-semibold tracking-tight">
              {detail.document.originalFileName}
            </h1>
            <Badge variant="outline">
              {detail.document.documentTypeName} v
              {detail.documentTypeVersion.versionNumber}
            </Badge>
            <Badge variant={revMeta.tone}>{revMeta.label}</Badge>
            <Badge variant={expMeta.tone}>{expMeta.label}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Compare Mode A (Split-View Review & Edit) · รองรับปุ่มลัด{" "}
            <kbd className="rounded border px-1 text-[11px]">Ctrl+S</kbd> Save Draft,{" "}
            <kbd className="rounded border px-1 text-[11px]">Ctrl+Enter</kbd> Approve
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Dialog open={rerunOpen} onOpenChange={setRerunOpen}>
            <DialogTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={!canOperateDocuments}
              >
                <Play className="h-3.5 w-3.5" />
                Re-run โมเดลอื่น
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>สั่ง Re-run เอกสารด้วย Provider / โหมดอื่น</DialogTitle>
                <DialogDescription>
                  ระบบจะสร้าง ExtractionRun ใหม่โดยไม่เขียนทับรันเดิม (BR-15)
                  เพื่อให้คุณเทียบผลข้ามรันได้ใน Compare Mode B
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Provider</Label>
                  <Select
                    value={rerunProvider}
                    onValueChange={(v) => setRerunProvider(v as ProviderType)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="LOCAL_CPU">
                        Local CPU (2-Stage OCR · FIFO)
                      </SelectItem>
                      <SelectItem value="MOCK_FOUNDRY">
                        Mock Foundry (OCR + Vision)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>โหมดประมวลผล</Label>
                  <Select
                    value={rerunMode}
                    onValueChange={(v) => setRerunMode(v as ProcessingMode)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="OCR">OCR</SelectItem>
                      <SelectItem value="VISION">VISION</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {apiMode === "mock" && rerunProvider === "MOCK_FOUNDRY" && (
                  <div className="space-y-1.5">
                    <Label>Mock Scenario</Label>
                    <Select
                      value={rerunScenario}
                      onValueChange={(v) => setRerunScenario(v as MockScenario)}
                    >
                      <SelectTrigger>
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

                {isRerunVisionBlocked && (
                  <Alert variant="destructive">
                    <XCircle className="h-4 w-4" />
                    <AlertTitle>Local CPU ไม่รองรับโหมด Vision (BR-09)</AlertTitle>
                    <AlertDescription>
                      กรุณาเปลี่ยนเป็นโหมด OCR หรือเลือก Mock Foundry
                    </AlertDescription>
                  </Alert>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setRerunOpen(false)}>
                  ยกเลิก
                </Button>
                <Button
                  disabled={isRerunVisionBlocked || isTriggeringRun}
                  onClick={() => void handleTriggerRerun()}
                >
                  {isTriggeringRun && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  ส่งคำสั่ง Re-run
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button asChild variant="secondary" size="sm">
            <Link href={`/documents/${documentId}/compare`}>
              <GitCompareArrows className="h-3.5 w-3.5" />
              Compare Mode B ({detail.runsSummary.length} Runs)
            </Link>
          </Button>

          <Button asChild variant="outline" size="sm">
            <Link href={`/documents/${documentId}/history`}>
              <History className="h-3.5 w-3.5" />
              Audit Timeline
            </Link>
          </Button>
        </div>
      </div>

      <RoleGuardBanner />

      {/* Stale Excel Warning Banner (BR-17 / Re-Edit after Commit) */}
      {detail.exportStatus === "STALE" && detail.latestExport && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            ⚠ ไฟล์ Excel ที่เคย Export ไว้ล้าสมัยแล้ว (Stale Export)
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              ไฟล์ <code>{detail.latestExport.fileName}</code> สร้างจาก Rev #
              {detail.latestExport.revisionNumber} แต่เอกสารถูกแก้ไขและอนุมัติเป็น Rev #
              {detail.latestApprovedRevision?.revisionNumber ?? "-"} แล้ว
            </span>
            {canOperateDocuments && detail.destination.enableExcelExport && (
              <Button
                size="sm"
                variant="default"
                disabled={isExporting}
                onClick={() => void handleExportExcel()}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export Excel เวอร์ชันล่าสุด
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Unapproved Draft Notice on Previously Approved Document */}
      {detail.document.hasUnapprovedDraft &&
        detail.latestApprovedRevision && (
          <Alert variant="info">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>
              มี Draft ที่ยังไม่ Approve (Rev #{detail.currentRevision?.revisionNumber})
            </AlertTitle>
            <AlertDescription>
              ข้อมูลที่ Commit ล่าสุดยังคงเป็น Rev #
              {detail.latestApprovedRevision.revisionNumber} กด{" "}
              <strong>Approve & Save</strong> เพื่ออัปเดต Dynamic JSON DB และมาร์กไฟล์
              Excel เดิมให้พร้อม Export เวอร์ชันใหม่
            </AlertDescription>
          </Alert>
        )}

      {/* Mobile Pane Switcher (<1024px) */}
      <div className="lg:hidden">
        <Tabs
          value={mobilePane}
          onValueChange={(v) => setMobilePane(v as "viewer" | "form")}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="viewer">ภาพเอกสารต้นฉบับ</TabsTrigger>
            <TabsTrigger value="form">ฟอร์มตรวจสอบและแก้ไข</TabsTrigger>
          </TabsList>
          <TabsContent value="viewer">{viewerPane}</TabsContent>
          <TabsContent value="form">{editorPane}</TabsContent>
        </Tabs>
      </div>

      {/* Desktop Split-View 50/50 */}
      <div className="hidden gap-4 lg:grid lg:grid-cols-2">
        {viewerPane}
        {editorPane}
      </div>
    </div>
  );
}
