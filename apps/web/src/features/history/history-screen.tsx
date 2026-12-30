"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  GitCompareArrows,
  History,
  Lock,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  AUDIT_EVENT_TYPES,
  isDocOcrApiError,
  type AuditEventDto,
  type DocumentDetailDto,
  type DocumentListItemDto,
  type DocumentRevisionDto,
  type DynamicJsonRecordDto,
  type ExcelExportArtifactDto,
  type JsonObject,
  type JsonValue,
} from "@/lib/contracts";
import { useWorkspace } from "@/providers/workspace-context";
import {
  auditEventMeta,
  dbSyncStatusMeta,
  exportStatusMeta,
  formatBytes,
  formatDateTimeTh,
  formatDurationMs,
  formatJsonValueDisplay,
  providerBadgeTone,
  providerLabel,
  reviewStatusMeta,
  revisionKindMeta,
  triggerBlobDownload,
} from "@/features/shared/format";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface FieldDiffEntry {
  fieldKey: string;
  oldValue: JsonValue;
  newValue: JsonValue;
}

function extractFieldChanges(payload: JsonObject | null): FieldDiffEntry[] {
  if (!payload) return [];
  const changesVal = payload.changes;
  if (!isJsonObject(changesVal)) return [];

  const entries: FieldDiffEntry[] = [];
  for (const [fieldKey, rawEntry] of Object.entries(changesVal)) {
    if (isJsonObject(rawEntry)) {
      entries.push({
        fieldKey,
        oldValue: rawEntry.old ?? null,
        newValue: rawEntry.new ?? null,
      });
    }
  }
  return entries;
}

function AuditTimelinePanel({
  events,
  isDocumentScoped,
  eventTypeFilter,
  onEventTypeFilterChange,
  searchQuery,
  onSearchQueryChange,
}: {
  events: AuditEventDto[];
  isDocumentScoped: boolean;
  eventTypeFilter: string;
  onEventTypeFilterChange: (value: string) => void;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
}) {
  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (eventTypeFilter !== "ALL" && ev.eventType !== eventTypeFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        ev.eventType,
        ev.actorId,
        ev.actorRole,
        ev.entityType,
        ev.entityId,
        ev.payload ? JSON.stringify(ev.payload) : "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [events, eventTypeFilter, searchQuery]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>
              Audit Timeline ({filtered.length} / {events.length} เหตุการณ์)
            </CardTitle>
            <CardDescription>
              บันทึกทุกเหตุการณ์ตามลำดับเวลาล่าสุดพร้อมรายละเอียดการแก้ไขค่าฟิลด์ (เก่า → ใหม่)
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                className="h-8 pl-8 text-xs"
                placeholder="ค้นหา Actor, ฟิลด์ หรือ Payload..."
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
              />
            </div>

            <Select
              value={eventTypeFilter}
              onValueChange={onEventTypeFilterChange}
            >
              <SelectTrigger
                className="h-8 w-52 text-xs"
                aria-label="กรองประเภทเหตุการณ์ Audit"
              >
                <SelectValue placeholder="ทุกเหตุการณ์" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">ทุกเหตุการณ์</SelectItem>
                {AUDIT_EVENT_TYPES.map((evt) => (
                  <SelectItem key={evt} value={evt}>
                    {auditEventMeta(evt).label} ({evt})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-subtle/40 p-8 text-center">
            <p className="text-sm font-semibold">
              ไม่พบรายการ Audit ที่ตรงกับตัวกรอง
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              ลองล้างตัวกรองเพื่อดูเหตุการณ์ทั้งหมด
            </p>
            {(eventTypeFilter !== "ALL" || searchQuery.trim() !== "") && (
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  onEventTypeFilterChange("ALL");
                  onSearchQueryChange("");
                }}
              >
                ล้างตัวกรอง
              </Button>
            )}
          </div>
        ) : (
          <ol className="relative space-y-4 border-l-2 border-border pl-5">
            {filtered.map((ev) => {
              const meta = auditEventMeta(ev.eventType);
              const fieldChanges =
                ev.eventType === "field_edited"
                  ? extractFieldChanges(ev.payload)
                  : [];

              return (
                <li key={ev.auditEventId} className="relative">
                  <span
                    className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-surface bg-primary"
                    aria-hidden="true"
                  />
                  <div className="rounded-lg border border-border bg-surface p-3.5 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={meta.tone}>{meta.label}</Badge>
                        <code className="text-[11px] text-muted-foreground">
                          {ev.eventType}
                        </code>
                        <span className="text-xs text-muted-foreground">
                          โดย{" "}
                          <strong className="font-mono text-foreground">
                            {ev.actorId}
                          </strong>{" "}
                          ({ev.actorRole})
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          #{ev.auditEventId}
                        </span>
                        <span>· {formatDateTimeTh(ev.createdAt)}</span>
                      </div>
                    </div>

                    {/* Field Edited Old -> New Diff Visual */}
                    {fieldChanges.length > 0 && (
                      <div className="mt-2.5 space-y-1.5 rounded-md border border-border bg-subtle/40 p-2.5 text-xs">
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          รายการค่าฟิลด์ที่เปลี่ยนแปลง (ค่าเดิม → ค่าใหม่):
                        </p>
                        {fieldChanges.map((diff) => (
                          <div
                            key={diff.fieldKey}
                            className="flex flex-wrap items-center gap-2"
                          >
                            <code className="rounded bg-surface px-1.5 py-0.5 text-[11px] font-semibold">
                              {diff.fieldKey}
                            </code>
                            <del className="rounded bg-status-danger-soft px-1.5 py-0.5 text-status-danger">
                              {formatJsonValueDisplay(diff.oldValue)}
                            </del>
                            <span className="text-muted-foreground">→</span>
                            <ins className="rounded bg-status-success-soft px-1.5 py-0.5 font-medium text-status-success no-underline">
                              {formatJsonValueDisplay(diff.newValue)}
                            </ins>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Generic Payload Summary */}
                    {ev.payload && fieldChanges.length === 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[11.5px]">
                        {Object.entries(ev.payload).map(([k, v]) => (
                          <span
                            key={k}
                            className="rounded border border-border bg-subtle/50 px-2 py-0.5 font-mono"
                          >
                            <span className="text-muted-foreground">{k}:</span>{" "}
                            <span className="text-foreground">
                              {typeof v === "object" && v !== null
                                ? JSON.stringify(v)
                                : String(v)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {!isDocumentScoped && ev.documentId && (
                      <div className="mt-2 flex flex-wrap gap-2 pt-1">
                        <Button
                          asChild
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs"
                        >
                          <Link href={`/documents/${ev.documentId}/history`}>
                            ดูประวัติเอกสารนี้
                          </Link>
                        </Button>
                        <Button
                          asChild
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs"
                        >
                          <Link href={`/documents/${ev.documentId}/review`}>
                            เปิดหน้า Review Mode A
                          </Link>
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

export function HistoryScreen({ documentId }: { documentId?: string }) {
  const { apiClient, actorContext } = useWorkspace();
  const isDocumentScoped = Boolean(documentId);

  const [events, setEvents] = React.useState<AuditEventDto[]>([]);
  const [documents, setDocuments] = React.useState<DocumentListItemDto[]>([]);
  const [dynamicRecords, setDynamicRecords] = React.useState<
    DynamicJsonRecordDto[]
  >([]);
  const [docDetail, setDocDetail] = React.useState<DocumentDetailDto | null>(
    null
  );
  const [revisions, setRevisions] = React.useState<DocumentRevisionDto[]>([]);
  const [exports, setExports] = React.useState<ExcelExportArtifactDto[]>([]);

  const [eventTypeFilter, setEventTypeFilter] = React.useState<string>("ALL");
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [isLoading, setIsLoading] = React.useState(true);
  const [errorText, setErrorText] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorText(null);

    async function load() {
      try {
        if (documentId) {
          const [detail, auditPage, revList, exportList] = await Promise.all([
            apiClient.getDocument(actorContext, documentId),
            apiClient.listAuditEvents(actorContext, {
              documentId,
              page: 1,
              pageSize: 100,
            }),
            apiClient.listRevisions(actorContext, documentId),
            apiClient.listExports(actorContext, documentId),
          ]);
          if (!active) return;
          setDocDetail(detail);
          setEvents(auditPage.items);
          setRevisions(revList);
          setExports(exportList);
        } else {
          const [auditPage, docPage, recordPage] = await Promise.all([
            apiClient.listAuditEvents(actorContext, { page: 1, pageSize: 100 }),
            apiClient.listDocuments(actorContext, { page: 1, pageSize: 50 }),
            apiClient.listDynamicRecords(actorContext, { page: 1, pageSize: 50 }),
          ]);
          if (!active) return;
          setEvents(auditPage.items);
          setDocuments(docPage.items);
          setDynamicRecords(recordPage.items);
        }
      } catch (err) {
        if (!active) return;
        setErrorText(
          isDocOcrApiError(err) ? err.problem.detail : "โหลดประวัติไม่สำเร็จ"
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [apiClient, actorContext, documentId]);

  async function handleDownloadExport(exportId: string) {
    try {
      const file = await apiClient.downloadExport(actorContext, exportId);
      triggerBlobDownload(file);
      toast.success(`ดาวน์โหลด ${file.fileName} แล้ว`);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "ดาวน์โหลดไม่สำเร็จ"
      );
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl space-y-4">
        <Skeleton className="h-12 w-80" />
        <Skeleton className="h-16" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (errorText) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-12 text-center">
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>ไม่สามารถโหลดข้อมูลประวัติได้</AlertTitle>
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
        <Button asChild variant="outline">
          <Link href="/history">กลับไปหน้าประวัติ Workspace</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {isDocumentScoped && (
              <Button asChild variant="ghost" size="sm" className="h-7 px-2">
                <Link href="/history">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  ประวัติทั้งหมด
                </Link>
              </Button>
            )}
            <History className="h-5 w-5 text-primary" />
            <h1 className="text-xl font-semibold tracking-tight">
              {isDocumentScoped && docDetail
                ? `ประวัติและ Audit: ${docDetail.document.originalFileName}`
                : "ประวัติเอกสารและ Append-only Audit Trail"}
            </h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {isDocumentScoped && docDetail
              ? `ประเภท: ${docDetail.document.documentTypeName} · ตรวจสอบย้อนกลับได้ครบทุกรัน Revision และไฟล์ Export`
              : "ติดตามทุกเหตุการณ์ระดับ Workspace, Dynamic JSON DB Records และประวัติการแก้ไขทุกฟิลด์"}
          </p>
        </div>

        {isDocumentScoped && documentId && (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="default">
              <Link href={`/documents/${documentId}/review`}>
                <FileCheck2 className="h-4 w-4" />
                Review Mode A
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/documents/${documentId}/compare`}>
                <GitCompareArrows className="h-4 w-4" />
                Compare Mode B
              </Link>
            </Button>
          </div>
        )}
      </div>

      {/* Append-Only Governance Banner (BR-17) */}
      <Alert variant="info">
        <Lock className="h-4 w-4" />
        <AlertTitle className="flex items-center gap-2">
          <span>Append-Only Audit Trail (BR-17)</span>
          <Badge variant="info" className="text-[10.5px]">
            Immutable · No Update / No Delete
          </Badge>
        </AlertTitle>
        <AlertDescription>
          ทุกเหตุการณ์การอัปโหลด รันโมเดล แก้ไขฟิลด์ เทียบผล อนุมัติ บันทึก DB ส่งออก Excel
          และสลับ Provider ถูกบันทึกแบบเพิ่มอย่างเดียว (Append-Only)
          ทุกบทบาทสามารถตรวจสอบได้แต่ไม่สามารถแก้ไขหรือลบประวัติย้อนหลังได้รวมถึง Workspace Admin
        </AlertDescription>
      </Alert>

      {/* Document-Scoped View */}
      {isDocumentScoped && docDetail ? (
        <Tabs defaultValue="audit">
          <TabsList className="flex-wrap">
            <TabsTrigger value="audit">
              Audit Timeline ({events.length})
            </TabsTrigger>
            <TabsTrigger value="runs">
              Extraction Runs ({docDetail.runsSummary.length})
            </TabsTrigger>
            <TabsTrigger value="revisions">
              Revisions ({revisions.length})
            </TabsTrigger>
            <TabsTrigger value="exports">
              Excel Exports ({exports.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="audit">
            <AuditTimelinePanel
              events={events}
              isDocumentScoped
              eventTypeFilter={eventTypeFilter}
              onEventTypeFilterChange={setEventTypeFilter}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
            />
          </TabsContent>

          <TabsContent value="runs">
            <Card>
              <CardHeader>
                <CardTitle>ประวัติการรันโมเดลทั้งหมด (Immutable ExtractionRuns)</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Run #</TableHead>
                      <TableHead>Provider & โหมด</TableHead>
                      <TableHead>โมเดล</TableHead>
                      <TableHead>สถานะ</TableHead>
                      <TableHead>เวลารวม</TableHead>
                      <TableHead>เวลาที่รัน</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {docDetail.runsSummary.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={6}
                          className="text-center text-xs text-muted-foreground"
                        >
                          ยังไม่มีผลรันสำหรับเอกสารนี้
                        </TableCell>
                      </TableRow>
                    ) : (
                      docDetail.runsSummary.map((r) => (
                        <TableRow key={r.runId}>
                          <TableCell className="font-mono font-semibold">
                            Run #{r.runNumber}
                          </TableCell>
                          <TableCell>
                            <Badge variant={providerBadgeTone(r.providerType)}>
                              {providerLabel(r.providerType)} · {r.processingMode}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {[r.ocrModel, r.llmOrVisionModel]
                              .filter(Boolean)
                              .join(" → ") || "—"}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                r.runStatus === "EXTRACTED" ? "success" : "danger"
                              }
                            >
                              {r.runStatus}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {formatDurationMs(r.totalDurationMs)}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDateTimeTh(r.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="revisions">
            <Card>
              <CardHeader>
                <CardTitle>ประวัติ Revision ({revisions.length})</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Revision</TableHead>
                      <TableHead>ประเภท</TableHead>
                      <TableHead>Validation</TableHead>
                      <TableHead>ผู้บันทึก</TableHead>
                      <TableHead>เวลา</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {revisions.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="text-center text-xs text-muted-foreground"
                        >
                          ยังไม่มีการสร้าง Revision
                        </TableCell>
                      </TableRow>
                    ) : (
                      revisions.map((rev) => {
                        const kindMeta = revisionKindMeta(rev.revisionKind);
                        return (
                          <TableRow key={rev.revisionId}>
                            <TableCell className="font-mono font-semibold">
                              Rev #{rev.revisionNumber}
                              {rev.revisionId ===
                                docDetail.document.latestApprovedRevisionId && (
                                <Badge variant="success" className="ml-2">
                                  Latest Approved
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge variant={kindMeta.tone}>
                                {kindMeta.label}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={rev.isValid ? "success" : "warning"}
                              >
                                {rev.isValid
                                  ? "Valid"
                                  : `${rev.validationErrors.length} issues`}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {rev.createdByActor} ({rev.createdByRole})
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {formatDateTimeTh(rev.createdAt)}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="exports">
            <Card>
              <CardHeader>
                <CardTitle>ประวัติการส่งออก Excel (.xlsx)</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ชื่อไฟล์</TableHead>
                      <TableHead>Revision</TableHead>
                      <TableHead>สถานะ</TableHead>
                      <TableHead>ผู้สร้าง / เวลา</TableHead>
                      <TableHead className="text-right">ดาวน์โหลด</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {exports.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="text-center text-xs text-muted-foreground"
                        >
                          ยังไม่มีประวัติการส่งออก Excel
                        </TableCell>
                      </TableRow>
                    ) : (
                      exports.map((exp) => (
                        <TableRow key={exp.exportId}>
                          <TableCell className="font-mono text-xs font-medium">
                            <span className="inline-flex items-center gap-1.5">
                              <FileSpreadsheet className="h-4 w-4 text-status-info" />
                              {exp.fileName}
                            </span>
                            <span className="ml-2 text-muted-foreground">
                              ({formatBytes(exp.fileSizeBytes)})
                            </span>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            Rev #{exp.revisionNumber}
                          </TableCell>
                          <TableCell>
                            <Badge variant={exp.isStale ? "warning" : "success"}>
                              {exp.isStale ? "ล้าสมัย (Stale)" : "ล่าสุด"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {exp.createdByActor} · {formatDateTimeTh(exp.createdAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void handleDownloadExport(exp.exportId)
                              }
                            >
                              <Download className="h-3.5 w-3.5" />
                              ดาวน์โหลด
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        /* Workspace-Wide View */
        <Tabs defaultValue="audit">
          <TabsList>
            <TabsTrigger value="audit">
              Audit Timeline ({events.length})
            </TabsTrigger>
            <TabsTrigger value="db">
              Dynamic JSON DB ({dynamicRecords.length})
            </TabsTrigger>
            <TabsTrigger value="documents">
              เอกสารทั้งหมด ({documents.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="audit">
            <AuditTimelinePanel
              events={events}
              isDocumentScoped={false}
              eventTypeFilter={eventTypeFilter}
              onEventTypeFilterChange={setEventTypeFilter}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
            />
          </TabsContent>

          <TabsContent value="db">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-status-success" />
                  <CardTitle>Dynamic JSON DB Records (BR-06)</CardTitle>
                </div>
                <CardDescription>
                  แสดงเฉพาะข้อมูลที่ผ่านการอนุมัติ (Approved) และบันทึกเข้าตารางกลาง SQL Server แล้ว
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {dynamicRecords.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    ยังไม่มีรายการใน Dynamic JSON DB
                  </p>
                ) : (
                  dynamicRecords.map((rec) => (
                    <div
                      key={rec.recordId}
                      className="rounded-lg border border-border bg-surface p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">
                            {rec.documentFileName ?? rec.documentId}
                          </span>
                          <Badge variant="outline">
                            {rec.documentTypeName ?? rec.documentTypeId}
                          </Badge>
                          <Badge variant="success" className="font-mono">
                            commit v{rec.commitVersion}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <ShieldCheck className="h-3.5 w-3.5 text-status-success" />
                          <span>
                            {rec.committedByActor} ·{" "}
                            {formatDateTimeTh(rec.updatedAt)}
                          </span>
                        </div>
                      </div>
                      <pre className="mt-3 max-h-52 overflow-auto rounded-md bg-subtle/60 p-3 font-mono text-xs">
                        {JSON.stringify(rec.payload, null, 2)}
                      </pre>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="documents">
            <Card>
              <CardHeader>
                <CardTitle>รายการเอกสารและทางลัดดูประวัติรายไฟล์</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>เอกสาร</TableHead>
                      <TableHead>ประเภท</TableHead>
                      <TableHead>สถานะ</TableHead>
                      <TableHead>DB / Excel</TableHead>
                      <TableHead className="text-right">เปิดดู</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {documents.map((doc) => {
                      const revMeta = reviewStatusMeta(doc.reviewStatus);
                      const dbMeta = dbSyncStatusMeta(doc.dbSyncStatus);
                      const expMeta = exportStatusMeta(doc.exportStatus);
                      return (
                        <TableRow key={doc.documentId}>
                          <TableCell className="font-semibold">
                            {doc.originalFileName}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {doc.documentTypeName}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={revMeta.tone}>{revMeta.label}</Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1.5">
                              <Badge variant={dbMeta.tone}>{dbMeta.label}</Badge>
                              <Badge variant={expMeta.tone}>{expMeta.label}</Badge>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex gap-1.5">
                              <Button asChild size="sm" variant="outline">
                                <Link href={`/documents/${doc.documentId}/history`}>
                                  Audit รายไฟล์
                                </Link>
                              </Button>
                              <Button asChild size="sm" variant="default">
                                <Link href={`/documents/${doc.documentId}/review`}>
                                  Review
                                </Link>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
