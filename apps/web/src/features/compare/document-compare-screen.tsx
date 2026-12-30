"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  GitCompareArrows,
  History,
  Loader2,
  Play,
  Sparkles,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  isDocOcrApiError,
  type CompareRunsResponse,
  type DocumentDetailDto,
  type ExtractedDataMap,
  type ExtractedLineItem,
  type ExtractionRunDetailDto,
  type FieldProvenanceMap,
  type JsonPrimitive,
  type ProcessingMode,
  type ProviderType,
} from "@/lib/contracts";
import { useWorkspace } from "@/providers/workspace-context";
import { RoleGuardBanner } from "@/features/shared/role-banner";
import {
  formatDateTimeTh,
  formatDurationMs,
  formatJsonValueDisplay,
  providerBadgeTone,
  providerLabel,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

type FieldPickChoice = "LEFT" | "RIGHT";

function RunMetadataCard({
  label,
  run,
  accentClass,
}: {
  label: string;
  run: ExtractionRunDetailDto;
  accentClass: string;
}) {
  return (
    <Card className={`border-t-4 ${accentClass}`}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm">
            {label} — Run #{run.runNumber}
          </CardTitle>
          <Badge variant={providerBadgeTone(run.providerType)}>
            {providerLabel(run.providerType)} · {run.processingMode}
          </Badge>
        </div>
        <CardDescription className="text-[11px]">
          ข้อมูล Metadata อ่านตรงจาก ExtractionRun (ไม่อ้างอิงค่า Workspace ปัจจุบัน)
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div>
          <span className="text-muted-foreground">OCR Model: </span>
          <span className="font-mono">{run.ocrModel ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">LLM / Vision: </span>
          <span className="font-mono">{run.llmOrVisionModel ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">เวลารวม: </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatDurationMs(run.totalDurationMs)}
          </span>
        </div>
        <div>
          <span className="text-muted-foreground">สถานะ: </span>
          <Badge
            variant={run.runStatus === "EXTRACTED" ? "success" : "danger"}
            className="text-[10.5px]"
          >
            {run.runStatus}
          </Badge>
        </div>
        <div className="col-span-2 text-[11px] text-muted-foreground">
          รันเมื่อ: {formatDateTimeTh(run.createdAt)} · Validation Issues:{" "}
          <span className="font-mono">{run.validationIssueCount}</span>
        </div>
      </CardContent>
    </Card>
  );
}

export function DocumentCompareScreen({ documentId }: { documentId: string }) {
  const router = useRouter();
  const {
    apiClient,
    actorContext,
    canOperateDocuments,
    refreshWorkspaceState,
  } = useWorkspace();

  const [detail, setDetail] = React.useState<DocumentDetailDto | null>(null);
  const [leftRunId, setLeftRunId] = React.useState<string>("");
  const [rightRunId, setRightRunId] = React.useState<string>("");
  const [compareData, setCompareData] =
    React.useState<CompareRunsResponse | null>(null);
  const [diffOnly, setDiffOnly] = React.useState<boolean>(false);
  const [fieldChoices, setFieldChoices] = React.useState<
    Record<string, FieldPickChoice>
  >({});
  const [lineItemChoices, setLineItemChoices] = React.useState<
    Record<string, FieldPickChoice>
  >({});

  const [isLoading, setIsLoading] = React.useState(true);
  const [isComparing, setIsComparing] = React.useState(false);
  const [isResolving, setIsResolving] = React.useState(false);
  const [errorText, setErrorText] = React.useState<string | null>(null);

  // Quick Re-run dialog when <2 runs exist
  const [rerunOpen, setRerunOpen] = React.useState(false);
  const [rerunProvider, setRerunProvider] =
    React.useState<ProviderType>("MOCK_FOUNDRY");
  const [rerunMode, setRerunMode] = React.useState<ProcessingMode>("VISION");
  const [isTriggeringRun, setIsTriggeringRun] = React.useState(false);

  const loadDocument = React.useCallback(async () => {
    setErrorText(null);
    try {
      const doc = await apiClient.getDocument(actorContext, documentId);
      setDetail(doc);
      // runsSummary is sorted newest first; pick Run A = older, Run B = newer
      if (doc.runsSummary.length >= 2) {
        const sortedAsc = [...doc.runsSummary].sort(
          (a, b) => a.runNumber - b.runNumber
        );
        const first = sortedAsc[0];
        const last = sortedAsc[sortedAsc.length - 1];
        setLeftRunId((prev) =>
          prev && doc.runsSummary.some((r) => r.runId === prev)
            ? prev
            : (first?.runId ?? "")
        );
        setRightRunId((prev) =>
          prev && doc.runsSummary.some((r) => r.runId === prev)
            ? prev
            : (last?.runId ?? "")
        );
      }
    } catch (err) {
      setErrorText(
        isDocOcrApiError(err) ? err.problem.detail : "โหลดข้อมูลเอกสารไม่สำเร็จ"
      );
    } finally {
      setIsLoading(false);
    }
  }, [apiClient, actorContext, documentId]);

  React.useEffect(() => {
    setIsLoading(true);
    void loadDocument();
  }, [loadDocument]);

  // Listen to job stream so Re-run completes and unlocks compare automatically
  React.useEffect(() => {
    const unsubscribe = apiClient.subscribeJobStream(actorContext, {
      documentId,
      onEvent: (evt) => {
        if (evt.event === "job.completed") {
          toast.success("Re-run เสร็จสิ้นแล้ว กำลังโหลดคู่เปรียบเทียบ...");
          void loadDocument();
        }
      },
    });
    return unsubscribe;
  }, [apiClient, actorContext, documentId, loadDocument]);

  React.useEffect(() => {
    if (!leftRunId || !rightRunId || leftRunId === rightRunId) {
      setCompareData(null);
      return;
    }
    let active = true;
    setIsComparing(true);
    apiClient
      .compareRuns(actorContext, documentId, leftRunId, rightRunId)
      .then((res) => {
        if (!active) return;
        setCompareData(res);
        // Default choices: prefer RIGHT (newer) for differing fields, LEFT otherwise
        const nextFieldChoices: Record<string, FieldPickChoice> = {};
        for (const f of res.fieldDiffs) {
          nextFieldChoices[f.fieldKey] = f.isDifferent ? "RIGHT" : "LEFT";
        }
        setFieldChoices(nextFieldChoices);

        const nextLineChoices: Record<string, FieldPickChoice> = {};
        for (const li of res.lineItemDiffs) {
          nextLineChoices[`${li.arrayFieldKey}:${li.rowIndex}`] = li.isDifferent
            ? "RIGHT"
            : "LEFT";
        }
        setLineItemChoices(nextLineChoices);
      })
      .catch((err) => {
        if (!active) return;
        toast.error(
          isDocOcrApiError(err) ? err.problem.detail : "เปรียบเทียบรันไม่สำเร็จ"
        );
      })
      .finally(() => {
        if (active) setIsComparing(false);
      });
    return () => {
      active = false;
    };
  }, [apiClient, actorContext, documentId, leftRunId, rightRunId]);

  async function handleResolve(
    strategy: "PROMOTE_LEFT" | "PROMOTE_RIGHT" | "FIELD_PICK"
  ) {
    if (!canOperateDocuments || !detail || !compareData) return;

    const resolvedData: ExtractedDataMap = {};
    const fieldProvenance: FieldProvenanceMap = {};
    const leftData = compareData.leftRun.extractedData ?? {};
    const rightData = compareData.rightRun.extractedData ?? {};

    for (const field of detail.documentTypeVersion.schema.fields) {
      if (field.dataType === "line_items") {
        if (strategy === "PROMOTE_LEFT") {
          resolvedData[field.fieldKey] = Array.isArray(leftData[field.fieldKey])
            ? structuredClone(leftData[field.fieldKey] as ExtractedLineItem[])
            : [];
          fieldProvenance[field.fieldKey] = {
            source: "LEFT",
            runId: compareData.leftRun.runId,
          };
        } else if (strategy === "PROMOTE_RIGHT") {
          resolvedData[field.fieldKey] = Array.isArray(rightData[field.fieldKey])
            ? structuredClone(rightData[field.fieldKey] as ExtractedLineItem[])
            : [];
          fieldProvenance[field.fieldKey] = {
            source: "RIGHT",
            runId: compareData.rightRun.runId,
          };
        } else {
          const rows: ExtractedLineItem[] = [];
          const matchingDiffs = compareData.lineItemDiffs.filter(
            (d) => d.arrayFieldKey === field.fieldKey
          );
          for (const diff of matchingDiffs) {
            const pick =
              lineItemChoices[`${diff.arrayFieldKey}:${diff.rowIndex}`] ??
              "RIGHT";
            const chosen = pick === "LEFT" ? diff.leftRow : diff.rightRow;
            if (chosen) {
              const typedRow: ExtractedLineItem = {};
              for (const [k, v] of Object.entries(chosen)) {
                typedRow[k] = (v as JsonPrimitive) ?? null;
              }
              rows.push(typedRow);
            }
          }
          resolvedData[field.fieldKey] = rows;
          fieldProvenance[field.fieldKey] = {
            source: "RIGHT",
            runId: compareData.rightRun.runId,
          };
        }
      } else {
        const pick: FieldPickChoice =
          strategy === "PROMOTE_LEFT"
            ? "LEFT"
            : strategy === "PROMOTE_RIGHT"
              ? "RIGHT"
              : (fieldChoices[field.fieldKey] ?? "RIGHT");
        const val =
          pick === "LEFT"
            ? (leftData[field.fieldKey] ?? null)
            : (rightData[field.fieldKey] ?? null);
        resolvedData[field.fieldKey] = val;
        fieldProvenance[field.fieldKey] = {
          source: pick,
          runId:
            pick === "LEFT"
              ? compareData.leftRun.runId
              : compareData.rightRun.runId,
        };
      }
    }

    setIsResolving(true);
    try {
      const res = await apiClient.resolveCompare(actorContext, documentId, {
        leftRunId: compareData.leftRun.runId,
        rightRunId: compareData.rightRun.runId,
        strategy,
        resolvedData,
        fieldProvenance,
        rowVersion: detail.document.rowVersion,
      });
      toast.success(
        `สร้าง Working Revision #${res.revision.revisionNumber} (compare_resolved) แล้ว กำลังเปิดหน้า Review...`
      );
      router.push(`/documents/${documentId}/review`);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "บันทึกผลเปรียบเทียบไม่สำเร็จ"
      );
    } finally {
      setIsResolving(false);
    }
  }

  async function handleTriggerRerun() {
    if (!canOperateDocuments) return;
    if (rerunProvider === "LOCAL_CPU" && rerunMode === "VISION") {
      toast.error("LOCAL_CPU ไม่รองรับโหมด VISION (BR-09)");
      return;
    }
    setIsTriggeringRun(true);
    try {
      await apiClient.triggerRun(
        actorContext,
        documentId,
        { providerType: rerunProvider, processingMode: rerunMode },
        { idempotencyKey: crypto.randomUUID() }
      );
      setRerunOpen(false);
      toast.success("ส่งคำสั่ง Re-run แล้ว รอผลสักครู่...");
      await refreshWorkspaceState();
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "สั่ง Re-run ไม่สำเร็จ"
      );
    } finally {
      setIsTriggeringRun(false);
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl space-y-4">
        <Skeleton className="h-12 w-96" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (errorText || !detail) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-12 text-center">
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>ไม่สามารถโหลดหน้าเปรียบเทียบได้</AlertTitle>
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
        <Button asChild variant="outline">
          <Link href="/queue">กลับไปหน้าคิวงาน</Link>
        </Button>
      </div>
    );
  }

  const runs = detail.runsSummary;
  const diffCount =
    (compareData?.fieldDiffs.filter((f) => f.isDifferent).length ?? 0) +
    (compareData?.lineItemDiffs.filter((l) => l.isDifferent).length ?? 0);
  const totalCompared =
    (compareData?.fieldDiffs.length ?? 0) +
    (compareData?.lineItemDiffs.length ?? 0);

  const visibleFieldDiffs = (compareData?.fieldDiffs ?? []).filter(
    (f) => !diffOnly || f.isDifferent
  );
  const visibleLineDiffs = (compareData?.lineItemDiffs ?? []).filter(
    (l) => !diffOnly || l.isDifferent
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="h-7 px-2">
              <Link href={`/documents/${documentId}/review`}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Review Mode A
              </Link>
            </Button>
            <GitCompareArrows className="h-5 w-5 text-status-info" />
            <h1 className="text-xl font-semibold tracking-tight">
              เทียบผลข้ามรัน / ข้ามโมเดล (Compare Mode B)
            </h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            เอกสาร: <strong>{detail.document.originalFileName}</strong> (
            {detail.document.documentTypeName}) · เลือกค่าทีละฟิลด์ (Pick A / Pick B)
            หรือ Promote ทั้งรันเพื่อสร้าง Working Revision
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link href={`/documents/${documentId}/history`}>
            <History className="h-4 w-4" />
            Audit Timeline
          </Link>
        </Button>
      </div>

      <RoleGuardBanner />

      {/* Empty Compare State (< 2 Runs) */}
      {runs.length < 2 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center p-12 text-center">
            <GitCompareArrows className="h-10 w-10 text-muted-foreground/60" />
            <h2 className="mt-3 text-base font-semibold">
              เอกสารนี้มีเพียง {runs.length} Run — ต้องมีอย่างน้อย 2 Runs เพื่อเทียบผล
            </h2>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              สั่ง Re-run ด้วย Provider หรือโหมดอื่น (เช่น Mock Foundry Vision)
              โดยไม่ทับรันเดิม เพื่อเปรียบเทียบความแม่นยำแบบฟิลด์ต่อฟิลด์
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Dialog open={rerunOpen} onOpenChange={setRerunOpen}>
                <DialogTrigger asChild>
                  <Button disabled={!canOperateDocuments}>
                    <Play className="h-4 w-4" />
                    สั่ง Re-run ด้วยโมเดลอื่น
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>สั่ง Re-run เพื่อสร้างคู่เปรียบเทียบ</DialogTitle>
                    <DialogDescription>
                      เลือก Provider และโหมดที่ต้องการรันเพิ่ม
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label>Provider</Label>
                      <Select
                        value={rerunProvider}
                        onValueChange={(v) => setRerunProvider(v as ProviderType)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="MOCK_FOUNDRY">Mock Foundry</SelectItem>
                          <SelectItem value="LOCAL_CPU">Local CPU</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Mode</Label>
                      <Select
                        value={rerunMode}
                        onValueChange={(v) => setRerunMode(v as ProcessingMode)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="VISION">VISION</SelectItem>
                          <SelectItem value="OCR">OCR</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {rerunProvider === "LOCAL_CPU" && rerunMode === "VISION" && (
                      <Alert variant="destructive">
                        <XCircle className="h-4 w-4" />
                        <AlertTitle>Local CPU ไม่รองรับโหมด Vision (BR-09)</AlertTitle>
                      </Alert>
                    )}
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setRerunOpen(false)}>
                      ยกเลิก
                    </Button>
                    <Button
                      disabled={
                        isTriggeringRun ||
                        (rerunProvider === "LOCAL_CPU" && rerunMode === "VISION")
                      }
                      onClick={() => void handleTriggerRerun()}
                    >
                      {isTriggeringRun && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      เริ่ม Re-run
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Button asChild variant="outline">
                <Link href={`/documents/${documentId}/review`}>
                  กลับไปหน้า Review Mode A
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Run Selector Bar */}
          <Card>
            <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="grid flex-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="selectRunA">Run A (ฝั่งซ้าย)</Label>
                  <Select value={leftRunId} onValueChange={setLeftRunId}>
                    <SelectTrigger id="selectRunA">
                      <SelectValue placeholder="เลือก Run A" />
                    </SelectTrigger>
                    <SelectContent>
                      {runs.map((r) => (
                        <SelectItem key={r.runId} value={r.runId}>
                          Run #{r.runNumber} · {providerLabel(r.providerType)} (
                          {r.processingMode}) · {formatDurationMs(r.totalDurationMs)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="selectRunB">Run B (ฝั่งขวา)</Label>
                  <Select value={rightRunId} onValueChange={setRightRunId}>
                    <SelectTrigger id="selectRunB">
                      <SelectValue placeholder="เลือก Run B" />
                    </SelectTrigger>
                    <SelectContent>
                      {runs.map((r) => (
                        <SelectItem key={r.runId} value={r.runId}>
                          Run #{r.runNumber} · {providerLabel(r.providerType)} (
                          {r.processingMode}) · {formatDurationMs(r.totalDurationMs)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 rounded-md border border-border bg-subtle/40 px-3 py-2">
                  <Switch
                    id="diffOnlySwitch"
                    checked={diffOnly}
                    onCheckedChange={setDiffOnly}
                  />
                  <Label htmlFor="diffOnlySwitch" className="cursor-pointer text-xs">
                    แสดงเฉพาะฟิลด์ที่ต่าง
                  </Label>
                  <Badge variant={diffCount > 0 ? "warning" : "success"}>
                    ต่างกัน {diffCount} / {totalCompared}
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          {leftRunId === rightRunId && (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>กรุณาเลือก Run A และ Run B ที่แตกต่างกัน</AlertTitle>
            </Alert>
          )}

          {isComparing ? (
            <Skeleton className="h-72" />
          ) : (
            compareData && (
              <>
                {/* Run A vs Run B Metadata Cards */}
                <div className="grid gap-4 md:grid-cols-2">
                  <RunMetadataCard
                    label="Run A (ซ้าย)"
                    run={compareData.leftRun}
                    accentClass="border-t-primary"
                  />
                  <RunMetadataCard
                    label="Run B (ขวา)"
                    run={compareData.rightRun}
                    accentClass="border-t-status-info"
                  />
                </div>

                {/* Scalar Field Diff Table */}
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle>เปรียบเทียบค่าฟิลด์ (Field-by-Field Diff)</CardTitle>
                        <CardDescription>
                          คลิก Pick A หรือ Pick B ในแต่ละแถว หรือใช้ปุ่ม Promote Run ด้านล่าง
                        </CardDescription>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={!canOperateDocuments || isResolving}
                            >
                              Promote Run A (#{compareData.leftRun.runNumber})
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                ยืนยัน Promote Run A (#{compareData.leftRun.runNumber}) ทั้งชุด?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                ระบบจะสร้าง Working Revision (COMPARE_RESOLVED) จากค่าทั้งหมดของ
                                Run #{compareData.leftRun.runNumber} บันทึกลง Audit
                                และส่งต่อไปหน้า Review เพื่อกด Approve
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => void handleResolve("PROMOTE_LEFT")}
                              >
                                ยืนยัน Promote Run A
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>

                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={!canOperateDocuments || isResolving}
                            >
                              Promote Run B (#{compareData.rightRun.runNumber})
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                ยืนยัน Promote Run B (#{compareData.rightRun.runNumber}) ทั้งชุด?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                ระบบจะสร้าง Working Revision (COMPARE_RESOLVED) จากค่าทั้งหมดของ
                                Run #{compareData.rightRun.runNumber} บันทึกลง Audit
                                และส่งต่อไปหน้า Review เพื่อกด Approve
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => void handleResolve("PROMOTE_RIGHT")}
                              >
                                ยืนยัน Promote Run B
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>

                        <Button
                          size="sm"
                          disabled={!canOperateDocuments || isResolving}
                          onClick={() => void handleResolve("FIELD_PICK")}
                        >
                          {isResolving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Sparkles className="h-4 w-4" />
                          )}
                          บันทึกค่าที่ Pick แล้วไปหน้า Review
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-52">ฟิลด์</TableHead>
                          <TableHead>
                            Run A (#{compareData.leftRun.runNumber} ·{" "}
                            {providerLabel(compareData.leftRun.providerType)})
                          </TableHead>
                          <TableHead>
                            Run B (#{compareData.rightRun.runNumber} ·{" "}
                            {providerLabel(compareData.rightRun.providerType)})
                          </TableHead>
                          <TableHead className="w-48 text-right">
                            เลือกค่า (Pick)
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleFieldDiffs.length === 0 ? (
                          <TableRow>
                            <TableCell
                              colSpan={4}
                              className="py-8 text-center text-xs text-muted-foreground"
                            >
                              <CheckCircle2 className="mx-auto mb-1.5 h-5 w-5 text-status-success" />
                              ฟิลด์ทั้งหมดใน Run A และ Run B มีค่าตรงกัน
                            </TableCell>
                          </TableRow>
                        ) : (
                          visibleFieldDiffs.map((diff) => {
                            const chosen = fieldChoices[diff.fieldKey] ?? "RIGHT";
                            return (
                              <TableRow
                                key={diff.fieldKey}
                                className={
                                  diff.isDifferent
                                    ? "bg-status-warning-soft/55 hover:bg-status-warning-soft/80"
                                    : ""
                                }
                              >
                                <TableCell>
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold">
                                      {diff.label}
                                    </span>
                                    {diff.isDifferent && (
                                      <Badge variant="warning" className="text-[10px]">
                                        ต่างกัน
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="font-mono text-[11px] text-muted-foreground">
                                    {diff.fieldKey}
                                  </p>
                                </TableCell>
                                <TableCell
                                  className={
                                    chosen === "LEFT"
                                      ? "font-semibold text-primary"
                                      : ""
                                  }
                                >
                                  {formatJsonValueDisplay(diff.leftValue)}
                                </TableCell>
                                <TableCell
                                  className={
                                    chosen === "RIGHT"
                                      ? "font-semibold text-status-info"
                                      : ""
                                  }
                                >
                                  {formatJsonValueDisplay(diff.rightValue)}
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={
                                        chosen === "LEFT" ? "default" : "outline"
                                      }
                                      className="h-7 px-2.5 text-xs"
                                      disabled={!canOperateDocuments}
                                      onClick={() =>
                                        setFieldChoices((prev) => ({
                                          ...prev,
                                          [diff.fieldKey]: "LEFT",
                                        }))
                                      }
                                    >
                                      {chosen === "LEFT" && (
                                        <Check className="h-3 w-3" />
                                      )}
                                      Pick A
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={
                                        chosen === "RIGHT" ? "default" : "outline"
                                      }
                                      className="h-7 px-2.5 text-xs"
                                      disabled={!canOperateDocuments}
                                      onClick={() =>
                                        setFieldChoices((prev) => ({
                                          ...prev,
                                          [diff.fieldKey]: "RIGHT",
                                        }))
                                      }
                                    >
                                      {chosen === "RIGHT" && (
                                        <Check className="h-3 w-3" />
                                      )}
                                      Pick B
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            );
                          })
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                {/* Line Items Diff Table */}
                {compareData.lineItemDiffs.length > 0 && (
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">
                        เปรียบเทียบตารางรายการย่อย (line_items)
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-32">แถว</TableHead>
                            <TableHead>Run A (#{compareData.leftRun.runNumber})</TableHead>
                            <TableHead>Run B (#{compareData.rightRun.runNumber})</TableHead>
                            <TableHead className="w-48 text-right">เลือกแถว</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {visibleLineDiffs.length === 0 ? (
                            <TableRow>
                              <TableCell
                                colSpan={4}
                                className="text-center text-xs text-muted-foreground"
                              >
                                รายการย่อยทุกแถวตรงกัน
                              </TableCell>
                            </TableRow>
                          ) : (
                            visibleLineDiffs.map((li) => {
                              const rowKey = `${li.arrayFieldKey}:${li.rowIndex}`;
                              const chosen = lineItemChoices[rowKey] ?? "RIGHT";
                              return (
                                <TableRow
                                  key={rowKey}
                                  className={
                                    li.isDifferent
                                      ? "bg-status-warning-soft/55"
                                      : ""
                                  }
                                >
                                  <TableCell className="font-mono text-xs">
                                    {li.arrayFieldKey}[{li.rowIndex + 1}]
                                    {li.isDifferent && (
                                      <Badge
                                        variant="warning"
                                        className="ml-1.5 text-[10px]"
                                      >
                                        ต่างกัน
                                      </Badge>
                                    )}
                                  </TableCell>
                                  <TableCell className="font-mono text-xs">
                                    {li.leftRow ? JSON.stringify(li.leftRow) : "—"}
                                  </TableCell>
                                  <TableCell className="font-mono text-xs">
                                    {li.rightRow ? JSON.stringify(li.rightRow) : "—"}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <div className="inline-flex gap-1">
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant={
                                          chosen === "LEFT" ? "default" : "outline"
                                        }
                                        className="h-7 px-2.5 text-xs"
                                        disabled={!canOperateDocuments}
                                        onClick={() =>
                                          setLineItemChoices((prev) => ({
                                            ...prev,
                                            [rowKey]: "LEFT",
                                          }))
                                        }
                                      >
                                        Pick A
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant={
                                          chosen === "RIGHT" ? "default" : "outline"
                                        }
                                        className="h-7 px-2.5 text-xs"
                                        disabled={!canOperateDocuments}
                                        onClick={() =>
                                          setLineItemChoices((prev) => ({
                                            ...prev,
                                            [rowKey]: "RIGHT",
                                          }))
                                        }
                                      >
                                        Pick B
                                      </Button>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              );
                            })
                          )}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                )}
              </>
            )
          )}
        </>
      )}
    </div>
  );
}
