"use client";

import * as React from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileStack,
  History,
  Loader2,
  Plus,
  Save,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  isDocOcrApiError,
  PRIMITIVE_FIELD_DATA_TYPES,
  SCHEMA_PATTERNS,
  SYSTEM_LIMITS,
  type DocumentTypeDetailDto,
  type DocumentTypeSchema,
  type DocumentTypeStatus,
  type DocumentTypeSummaryDto,
  type ExcelMappingConfig,
  type FieldDataType,
  type LineItemsFieldDefinition,
  type PrimitiveFieldDataType,
  type ProcessingMode,
  type RowRepeatMapping,
  type ScalarFieldDefinition,
  type SchemaFieldDefinition,
  type SingleCellMapping,
} from "@/lib/contracts";
import { validateExcelMapping } from "@/lib/api";
import { useWorkspace } from "@/providers/workspace-context";
import { RoleGuardBanner } from "@/features/shared/role-banner";
import { formatBytes, formatDateTimeTh } from "@/features/shared/format";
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
import { Textarea } from "@/components/ui/textarea";

const FIELD_TYPE_LABELS: Record<FieldDataType, string> = {
  string: "ข้อความ (string)",
  number: "ตัวเลข (number)",
  date: "วันที่ YYYY-MM-DD (date)",
  boolean: "ใช่/ไม่ใช่ (boolean)",
  line_items: "ตารางรายการย่อย (line_items)",
};

interface SchemaValidationError {
  path: string;
  message: string;
}

function validateSchemaClient(schema: DocumentTypeSchema): SchemaValidationError[] {
  const issues: SchemaValidationError[] = [];
  if (schema.fields.length === 0) {
    issues.push({
      path: "schema",
      message: "ต้องกำหนดฟิลด์อย่างน้อย 1 ฟิลด์",
    });
    return issues;
  }

  const seenTop = new Set<string>();
  schema.fields.forEach((field, idx) => {
    const key = field.fieldKey.trim();
    if (!key) {
      issues.push({
        path: `field[${idx}]`,
        message: `ฟิลด์แถวที่ ${idx + 1}: กรุณาระบุ field_key`,
      });
    } else if (!SCHEMA_PATTERNS.FIELD_KEY.test(key)) {
      issues.push({
        path: `field[${idx}]`,
        message: `field_key "${key}" ต้องขึ้นต้นด้วย a-z และใช้เฉพาะ a-z, 0-9, _`,
      });
    } else if (seenTop.has(key)) {
      issues.push({
        path: `field[${idx}]`,
        message: `field_key "${key}" ซ้ำกันใน Schema เดียวกัน (BR-03)`,
      });
    } else {
      seenTop.add(key);
    }

    if (!field.label.trim()) {
      issues.push({
        path: `field[${idx}].label`,
        message: `ฟิลด์ "${key || `#${idx + 1}`}": กรุณาระบุชื่อแสดงผล`,
      });
    }

    if (field.dataType === "line_items") {
      if (field.itemFields.length === 0) {
        issues.push({
          path: `field[${idx}].itemFields`,
          message: `ตาราง "${field.label || key}" ต้องมีคอลัมน์ย่อยอย่างน้อย 1 คอลัมน์`,
        });
      }
      const seenItems = new Set<string>();
      field.itemFields.forEach((sub, subIdx) => {
        const subKey = sub.fieldKey.trim();
        if (!SCHEMA_PATTERNS.FIELD_KEY.test(subKey)) {
          issues.push({
            path: `field[${idx}].itemFields[${subIdx}]`,
            message: `ฟิลด์ย่อย "${subKey || `#${subIdx + 1}`}" ใน ${key} ไม่ตรงรูปแบบ field_key`,
          });
        } else if (seenItems.has(subKey)) {
          issues.push({
            path: `field[${idx}].itemFields[${subIdx}]`,
            message: `ฟิลด์ย่อย "${subKey}" ซ้ำกันใน ${key}`,
          });
        } else {
          seenItems.add(subKey);
        }
      });
    }
  });

  return issues;
}

function createEmptyScalarField(index: number): ScalarFieldDefinition {
  return {
    fieldKey: `field_${index}`,
    label: `ฟิลด์ใหม่ ${index}`,
    dataType: "string",
    required: false,
    description: "",
  };
}

export function DocumentTypesScreen() {
  const {
    apiClient,
    apiMode,
    actorContext,
    providerConfig,
    canManageWorkspace,
  } = useWorkspace();

  const [statusFilter, setStatusFilter] = React.useState<DocumentTypeStatus>("ACTIVE");
  const [summaries, setSummaries] = React.useState<DocumentTypeSummaryDto[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<DocumentTypeDetailDto | null>(null);
  const [isLoadingList, setIsLoadingList] = React.useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = React.useState(false);

  // Editable form state for selected Document Type
  const [editName, setEditName] = React.useState("");
  const [editDescription, setEditDescription] = React.useState("");
  const [editDefaultMode, setEditDefaultMode] = React.useState<ProcessingMode>("OCR");
  const [editSchema, setEditSchema] = React.useState<DocumentTypeSchema>({
    schemaVersion: 1,
    fields: [],
  });

  // Editable destination state
  const [enableDb, setEnableDb] = React.useState(true);
  const [enableExcel, setEnableExcel] = React.useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<string | null>(
    null
  );
  const [excelMapping, setExcelMapping] = React.useState<ExcelMappingConfig>({
    sheetName: "",
    singleCellMappings: [],
    rowRepeatMappings: [],
  });

  const [isSavingSchema, setIsSavingSchema] = React.useState(false);
  const [isSavingDestination, setIsSavingDestination] = React.useState(false);
  const [isUploadingTemplate, setIsUploadingTemplate] = React.useState(false);
  const [isArchiving, setIsArchiving] = React.useState(false);

  // Create new Document Type dialog state
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newDescription, setNewDescription] = React.useState("");
  const [newMode, setNewMode] = React.useState<ProcessingMode>("OCR");
  const [newEnableDb, setNewEnableDb] = React.useState(true);
  const [isCreating, setIsCreating] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const hydrateDetailForm = React.useCallback((dt: DocumentTypeDetailDto) => {
    setDetail(dt);
    setEditName(dt.name);
    setEditDescription(dt.description ?? "");
    setEditDefaultMode(dt.defaultProcessingMode);
    setEditSchema(structuredClone(dt.currentVersion.schema));
    setEnableDb(dt.destination.enableDynamicJsonDb);
    setEnableExcel(dt.destination.enableExcelExport);

    const tplId =
      dt.destination.excelTemplateId ??
      dt.excelTemplates[0]?.excelTemplateId ??
      null;
    setSelectedTemplateId(tplId);

    const tpl = dt.excelTemplates.find((t) => t.excelTemplateId === tplId);
    if (dt.destination.excelMapping) {
      setExcelMapping(structuredClone(dt.destination.excelMapping));
    } else {
      setExcelMapping({
        sheetName: tpl?.sheets[0]?.name ?? "",
        singleCellMappings: [],
        rowRepeatMappings: [],
      });
    }
  }, []);

  const loadList = React.useCallback(
    async (preferId?: string | null) => {
      setIsLoadingList(true);
      try {
        const list = await apiClient.listDocumentTypes(actorContext, statusFilter);
        setSummaries(list);
        const targetId =
          preferId && list.some((i) => i.documentTypeId === preferId)
            ? preferId
            : selectedId && list.some((i) => i.documentTypeId === selectedId)
              ? selectedId
              : (list[0]?.documentTypeId ?? null);
        setSelectedId(targetId);
        if (!targetId) {
          setDetail(null);
        }
      } catch (err) {
        const msg = isDocOcrApiError(err)
          ? err.problem.detail
          : "โหลดรายการประเภทเอกสารไม่สำเร็จ";
        toast.error(msg);
      } finally {
        setIsLoadingList(false);
      }
    },
    [apiClient, actorContext, statusFilter, selectedId]
  );

  React.useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorContext.workspaceId, statusFilter]);

  React.useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let active = true;
    setIsLoadingDetail(true);
    apiClient
      .getDocumentType(actorContext, selectedId)
      .then((dt) => {
        if (active) hydrateDetailForm(dt);
      })
      .catch((err) => {
        if (!active) return;
        toast.error(
          isDocOcrApiError(err)
            ? err.problem.detail
            : "โหลดรายละเอียดประเภทเอกสารไม่สำเร็จ"
        );
      })
      .finally(() => {
        if (active) setIsLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [apiClient, actorContext, selectedId, hydrateDetailForm]);

  const schemaIssues = React.useMemo(
    () => validateSchemaClient(editSchema),
    [editSchema]
  );

  const selectedTemplate = React.useMemo(
    () =>
      detail?.excelTemplates.find(
        (t) => t.excelTemplateId === selectedTemplateId
      ) ?? null,
    [detail, selectedTemplateId]
  );

  const selectedSheetMeta = React.useMemo(
    () =>
      selectedTemplate?.sheets.find((s) => s.name === excelMapping.sheetName) ??
      null,
    [selectedTemplate, excelMapping.sheetName]
  );

  const excelValidation = React.useMemo(() => {
    if (!enableExcel || !detail || !selectedTemplate) {
      return { isValid: true, errorCode: null, errors: {} as Record<string, string[]> };
    }
    return validateExcelMapping(
      detail.currentVersion.schema,
      selectedTemplate.sheets,
      excelMapping
    );
  }, [enableExcel, detail, selectedTemplate, excelMapping]);

  const scalarFields = React.useMemo(
    () =>
      (detail?.currentVersion.schema.fields ?? []).filter(
        (f): f is ScalarFieldDefinition => f.dataType !== "line_items"
      ),
    [detail]
  );

  const lineItemFields = React.useMemo(
    () =>
      (detail?.currentVersion.schema.fields ?? []).filter(
        (f): f is LineItemsFieldDefinition => f.dataType === "line_items"
      ),
    [detail]
  );

  // --- Schema Builder Handlers ---
  function handleAddField(dataType: FieldDataType) {
    if (!canManageWorkspace) return;
    const nextIdx = editSchema.fields.length + 1;
    const newField: SchemaFieldDefinition =
      dataType === "line_items"
        ? {
            fieldKey: `line_items_${nextIdx}`,
            label: "รายการย่อย",
            dataType: "line_items",
            required: false,
            itemFields: [
              {
                fieldKey: "description",
                label: "รายละเอียด",
                dataType: "string",
                required: true,
              },
              {
                fieldKey: "amount",
                label: "จำนวนเงิน",
                dataType: "number",
                required: true,
              },
            ],
          }
        : {
            ...createEmptyScalarField(nextIdx),
            dataType,
          };

    setEditSchema({
      ...editSchema,
      fields: [...editSchema.fields, newField],
    });
  }

  function handleUpdateField(index: number, nextField: SchemaFieldDefinition) {
    if (!canManageWorkspace) return;
    const nextFields = [...editSchema.fields];
    nextFields[index] = nextField;
    setEditSchema({ ...editSchema, fields: nextFields });
  }

  function handleChangeFieldType(index: number, nextType: FieldDataType) {
    const current = editSchema.fields[index];
    if (!current || !canManageWorkspace) return;
    if (nextType === "line_items") {
      handleUpdateField(index, {
        fieldKey: current.fieldKey,
        label: current.label,
        dataType: "line_items",
        required: current.required,
        description: current.description,
        itemFields: [
          {
            fieldKey: "description",
            label: "รายละเอียด",
            dataType: "string",
            required: true,
          },
          {
            fieldKey: "amount",
            label: "จำนวนเงิน",
            dataType: "number",
            required: true,
          },
        ],
      });
    } else {
      handleUpdateField(index, {
        fieldKey: current.fieldKey,
        label: current.label,
        dataType: nextType,
        required: current.required,
        description: current.description,
        formatHint: nextType === "date" ? "YYYY-MM-DD" : undefined,
      });
    }
  }

  function handleRemoveField(index: number) {
    if (!canManageWorkspace) return;
    setEditSchema({
      ...editSchema,
      fields: editSchema.fields.filter((_, i) => i !== index),
    });
  }

  function handleAddLineItemSubField(fieldIdx: number) {
    const target = editSchema.fields[fieldIdx];
    if (!target || target.dataType !== "line_items" || !canManageWorkspace) return;
    const nextItem: ScalarFieldDefinition = {
      fieldKey: `col_${target.itemFields.length + 1}`,
      label: `คอลัมน์ ${target.itemFields.length + 1}`,
      dataType: "string",
      required: false,
    };
    handleUpdateField(fieldIdx, {
      ...target,
      itemFields: [...target.itemFields, nextItem],
    });
  }

  function handleUpdateLineItemSubField(
    fieldIdx: number,
    subIdx: number,
    nextSub: ScalarFieldDefinition
  ) {
    const target = editSchema.fields[fieldIdx];
    if (!target || target.dataType !== "line_items" || !canManageWorkspace) return;
    const nextItems = [...target.itemFields];
    nextItems[subIdx] = nextSub;
    handleUpdateField(fieldIdx, { ...target, itemFields: nextItems });
  }

  function handleRemoveLineItemSubField(fieldIdx: number, subIdx: number) {
    const target = editSchema.fields[fieldIdx];
    if (!target || target.dataType !== "line_items" || !canManageWorkspace) return;
    handleUpdateField(fieldIdx, {
      ...target,
      itemFields: target.itemFields.filter((_, i) => i !== subIdx),
    });
  }

  async function handleCreateDocumentType(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageWorkspace) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error("กรุณาระบุชื่อประเภทเอกสาร");
      return;
    }
    setIsCreating(true);
    try {
      const created = await apiClient.createDocumentType(actorContext, {
        name: trimmed,
        description: newDescription.trim() || null,
        defaultProcessingMode: newMode,
        schema: {
          schemaVersion: 1,
          fields: [
            {
              fieldKey: "document_no",
              label: "เลขที่เอกสาร",
              dataType: "string",
              required: true,
            },
            {
              fieldKey: "issue_date",
              label: "วันที่ออกเอกสาร",
              dataType: "date",
              required: true,
              formatHint: "YYYY-MM-DD",
            },
            {
              fieldKey: "total_amount",
              label: "ยอดรวม",
              dataType: "number",
              required: true,
            },
          ],
        },
        destination: {
          enableDynamicJsonDb: newEnableDb,
          enableExcelExport: false,
        },
      });
      setCreateDialogOpen(false);
      setNewName("");
      setNewDescription("");
      setNewMode("OCR");
      setNewEnableDb(true);
      setStatusFilter("ACTIVE");
      await loadList(created.documentTypeId);
      hydrateDetailForm(created);
      toast.success(`สร้างประเภทเอกสาร "${created.name}" (v1) แล้ว`);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err)
          ? err.problem.detail
          : "สร้างประเภทเอกสารไม่สำเร็จ"
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleSaveSchema() {
    if (!canManageWorkspace || !detail || schemaIssues.length > 0) return;
    setIsSavingSchema(true);
    try {
      const prevVersion = detail.currentVersion.versionNumber;
      const updated = await apiClient.updateDocumentType(
        actorContext,
        detail.documentTypeId,
        {
          name: editName.trim(),
          description: editDescription.trim() || null,
          defaultProcessingMode: editDefaultMode,
          schema: editSchema,
          rowVersion: detail.rowVersion,
        }
      );
      hydrateDetailForm(updated);
      await loadList(updated.documentTypeId);
      if (updated.currentVersion.versionNumber > prevVersion) {
        toast.success(
          `บันทึก Schema เป็นเวอร์ชันใหม่ v${updated.currentVersion.versionNumber} แล้ว (เอกสารเก่ายังผูกกับ v${prevVersion})`
        );
      } else {
        toast.success("บันทึกข้อมูลประเภทเอกสารแล้ว");
      }
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "บันทึก Schema ไม่สำเร็จ"
      );
    } finally {
      setIsSavingSchema(false);
    }
  }

  async function handleArchive() {
    if (!canManageWorkspace || !detail) return;
    setIsArchiving(true);
    try {
      await apiClient.archiveDocumentType(actorContext, detail.documentTypeId);
      toast.success(`Archive ประเภทเอกสาร "${detail.name}" แล้ว`);
      await loadList(null);
    } catch (err) {
      toast.error(
        isDocOcrApiError(err) ? err.problem.detail : "Archive ไม่สำเร็จ"
      );
    } finally {
      setIsArchiving(false);
    }
  }

  // --- Excel Template & Destination Handlers ---
  async function handleUploadTemplateFile(file: File) {
    if (!canManageWorkspace || !detail) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      toast.error("รองรับเฉพาะไฟล์นามสกุล .xlsx เท่านั้น (BR-07)");
      return;
    }
    if (file.size > SYSTEM_LIMITS.MAX_EXCEL_TEMPLATE_SIZE_BYTES) {
      toast.error("ไฟล์ Excel Template ต้องมีขนาดไม่เกิน 10 MB (BR-07)");
      return;
    }
    setIsUploadingTemplate(true);
    try {
      const uploaded = await apiClient.uploadExcelTemplate(
        actorContext,
        detail.documentTypeId,
        file
      );
      const refreshed = await apiClient.getDocumentType(
        actorContext,
        detail.documentTypeId
      );
      hydrateDetailForm(refreshed);
      setEnableExcel(true);
      setSelectedTemplateId(uploaded.excelTemplateId);
      setExcelMapping((prev) => ({
        ...prev,
        sheetName: uploaded.sheets[0]?.name ?? prev.sheetName,
      }));
      toast.success(
        `อัปโหลดเทมเพลต ${uploaded.fileName} (v${uploaded.versionNumber}) สำเร็จ`
      );
    } catch (err) {
      toast.error(
        isDocOcrApiError(err)
          ? err.problem.detail
          : "อัปโหลด Excel Template ไม่สำเร็จ"
      );
    } finally {
      setIsUploadingTemplate(false);
    }
  }

  async function handleMockUploadSampleTemplate() {
    const sampleBlob = new Blob(["Mock XLSX Template Payload"], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const sampleFile = new File(
      [sampleBlob],
      `template-${detail?.name ?? "doc"}-v${(detail?.excelTemplates.length ?? 0) + 1}.xlsx`,
      {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }
    );
    await handleUploadTemplateFile(sampleFile);
  }

  function handleAddSingleCellMapping() {
    const defaultField = scalarFields[0]?.fieldKey ?? "";
    const next: SingleCellMapping = {
      cell: "",
      fieldKey: defaultField,
    };
    setExcelMapping({
      ...excelMapping,
      singleCellMappings: [...excelMapping.singleCellMappings, next],
    });
  }

  function handleAddRowRepeatMapping() {
    const arrayField = lineItemFields[0];
    if (!arrayField) {
      toast.error("Schema นี้ยังไม่มีฟิลด์ชนิด line_items");
      return;
    }
    const cols = arrayField.itemFields.slice(0, 4).map((sub, idx) => ({
      column: String.fromCharCode(65 + idx),
      itemFieldKey: sub.fieldKey,
    }));
    const next: RowRepeatMapping = {
      arrayFieldKey: arrayField.fieldKey,
      startRow: 10,
      insertMode: "INSERT_ROWS",
      columns: cols,
    };
    setExcelMapping({
      ...excelMapping,
      rowRepeatMappings: [...excelMapping.rowRepeatMappings, next],
    });
  }

  async function handleSaveDestination() {
    if (!canManageWorkspace || !detail) return;
    if (!enableDb && !enableExcel) {
      toast.error("ต้องเปิดใช้งานปลายทางอย่างน้อย 1 แบบ (BR-05)");
      return;
    }
    if (enableExcel && !selectedTemplateId) {
      toast.error("กรุณาอัปโหลดหรือเลือกไฟล์ Excel Template ก่อน (BR-07)");
      return;
    }
    if (enableExcel && !excelValidation.isValid) {
      toast.error("กรุณาแก้ไขจุดขัดแย้งของ Excel Mapping ก่อนบันทึก");
      return;
    }

    setIsSavingDestination(true);
    try {
      await apiClient.updateDestination(actorContext, detail.documentTypeId, {
        enableDynamicJsonDb: enableDb,
        enableExcelExport: enableExcel,
        excelTemplateId: enableExcel ? selectedTemplateId : null,
        excelMapping: enableExcel ? excelMapping : null,
      });
      const refreshed = await apiClient.getDocumentType(
        actorContext,
        detail.documentTypeId
      );
      hydrateDetailForm(refreshed);
      await loadList(refreshed.documentTypeId);
      toast.success("บันทึกการตั้งค่าปลายทางและ Excel Mapping แล้ว");
    } catch (err) {
      toast.error(
        isDocOcrApiError(err)
          ? err.problem.detail
          : "บันทึกปลายทางไม่สำเร็จ"
      );
    } finally {
      setIsSavingDestination(false);
    }
  }

  const excelErrorEntries = Object.entries(excelValidation.errors);
  const canSaveDestination =
    canManageWorkspace &&
    (enableDb || enableExcel) &&
    (!enableExcel || (Boolean(selectedTemplateId) && excelValidation.isValid));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <FileStack className="h-5 w-5 text-primary" />
            <h1 className="text-xl font-semibold tracking-tight">
              ประเภทเอกสาร, Field Schema & ปลายทางส่งออก
            </h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            กำหนดโครงสร้างฟิลด์สกัดข้อมูล ปลายทาง Dynamic JSON DB และพิกัด Excel Template
            (Single-cell & Row-repeat)
          </p>
        </div>

        <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm" disabled={!canManageWorkspace}>
              <Plus className="h-4 w-4" />
              สร้างประเภทเอกสารใหม่
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>สร้างประเภทเอกสารใหม่</DialogTitle>
              <DialogDescription>
                ระบบจะสร้างเวอร์ชัน v1 พร้อมฟิลด์เริ่มต้น 3 ฟิลด์และเปิดให้ปรับแต่ง Schema
                กับ Excel Mapping ต่อได้ทันที
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateDocumentType} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="newTypeName">ชื่อประเภทเอกสาร *</Label>
                <Input
                  id="newTypeName"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="เช่น ใบกำกับภาษี, ใบสั่งซื้อ (PO)"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="newTypeDesc">คำอธิบาย</Label>
                <Textarea
                  id="newTypeDesc"
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="อธิบายขอบเขตเอกสารเพื่อช่วยผู้ใช้งานเลือกให้ถูกประเภท"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="newTypeMode">โหมดประมวลผลเริ่มต้น</Label>
                <Select
                  value={newMode}
                  onValueChange={(v) => setNewMode(v as ProcessingMode)}
                >
                  <SelectTrigger id="newTypeMode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="OCR">OCR (รองรับทั้ง Local CPU & Foundry)</SelectItem>
                    <SelectItem value="VISION">
                      Vision (รองรับเฉพาะ Mock / Azure Foundry)
                    </SelectItem>
                  </SelectContent>
                </Select>
                {newMode === "VISION" &&
                  providerConfig?.activeProvider === "LOCAL_CPU" && (
                    <p className="text-[11px] text-status-warning">
                      หมายเหตุ: Workspace ปัจจุบันใช้ Local CPU ซึ่งไม่รองรับโหมด Vision (BR-09)
                    </p>
                  )}
              </div>
              <div className="flex items-center justify-between rounded-md border border-border bg-subtle/40 px-3 py-2.5">
                <div>
                  <p className="text-xs font-semibold">เปิดปลายทาง Dynamic JSON DB</p>
                  <p className="text-[11px] text-muted-foreground">
                    บันทึกข้อมูลที่อนุมัติแล้วลง SQL Server (สามารถเพิ่ม Excel ภายหลังได้)
                  </p>
                </div>
                <Switch
                  checked={newEnableDb}
                  onCheckedChange={setNewEnableDb}
                  disabled
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateDialogOpen(false)}
                >
                  ยกเลิก
                </Button>
                <Button type="submit" disabled={isCreating}>
                  {isCreating && <Loader2 className="h-4 w-4 animate-spin" />}
                  สร้างประเภทเอกสาร
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <RoleGuardBanner requireAdmin />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Master List */}
        <Card className="lg:col-span-4">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>รายการประเภทเอกสาร</CardTitle>
              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as DocumentTypeStatus)}
              >
                <SelectTrigger className="h-8 w-28 text-xs" aria-label="กรองสถานะประเภทเอกสาร">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">ใช้งานอยู่</SelectItem>
                  <SelectItem value="ARCHIVED">Archived</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {isLoadingList ? (
              <div className="space-y-2">
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
              </div>
            ) : summaries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-subtle/40 p-6 text-center">
                <FileStack className="mx-auto h-8 w-8 text-muted-foreground/60" />
                <p className="mt-2 text-sm font-semibold text-foreground">
                  {statusFilter === "ACTIVE"
                    ? "ยังไม่มีประเภทเอกสารที่เปิดใช้งาน"
                    : "ไม่มีประเภทเอกสารที่ถูก Archive"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {statusFilter === "ACTIVE"
                    ? "สร้างประเภทเอกสารแรกเพื่อกำหนด Schema และเปิดรับอัปโหลดเอกสาร"
                    : "ประเภทเอกสารที่ถูก Archive จะยังคงผูกกับเอกสารเดิมอย่างปลอดภัย (BR-04)"}
                </p>
                {statusFilter === "ACTIVE" && canManageWorkspace && (
                  <Button
                    size="sm"
                    className="mt-3"
                    onClick={() => setCreateDialogOpen(true)}
                  >
                    <Plus className="h-4 w-4" />
                    สร้างประเภทเอกสารแรก
                  </Button>
                )}
              </div>
            ) : (
              summaries.map((item) => {
                const isSelected = item.documentTypeId === selectedId;
                return (
                  <button
                    key={item.documentTypeId}
                    type="button"
                    onClick={() => setSelectedId(item.documentTypeId)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isSelected
                        ? "border-primary bg-brand-soft/60"
                        : "border-border bg-surface hover:bg-subtle/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-foreground">{item.name}</p>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        v{item.currentVersionNumber}
                      </Badge>
                    </div>
                    {item.description && (
                      <p className="mt-1 line-clamp-2 text-[11.5px] text-muted-foreground">
                        {item.description}
                      </p>
                    )}
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="text-[11px]">
                        {item.fieldCount} ฟิลด์
                      </Badge>
                      <Badge variant="secondary" className="text-[11px]">
                        {item.documentCount} เอกสาร
                      </Badge>
                      {item.enableDynamicJsonDb && (
                        <Badge variant="success" className="text-[10.5px]">
                          JSON DB
                        </Badge>
                      )}
                      {item.enableExcelExport && (
                        <Badge variant="info" className="text-[10.5px]">
                          Excel
                        </Badge>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Right Detail Editor */}
        <div className="lg:col-span-8">
          {isLoadingDetail ? (
            <Card>
              <CardContent className="space-y-4 p-6">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-64" />
              </CardContent>
            </Card>
          ) : !detail ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center p-12 text-center">
                <FileStack className="h-10 w-10 text-muted-foreground/50" />
                <p className="mt-3 text-sm font-semibold">
                  เลือกประเภทเอกสารจากรายการด้านซ้าย หรือสร้างประเภทใหม่
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  คุณสามารถกำหนดฟิลด์สกัดข้อมูล (Schema), ปลายทางฐานข้อมูล และพิกัด Excel
                  Template ได้จากที่นี่
                </p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">{detail.name}</CardTitle>
                      <Badge variant="outline" className="font-mono">
                        Schema v{detail.currentVersion.versionNumber}
                      </Badge>
                      <Badge
                        variant={detail.status === "ACTIVE" ? "success" : "secondary"}
                      >
                        {detail.status}
                      </Badge>
                    </div>
                    <CardDescription className="mt-1">
                      มีเอกสารผูกใช้งาน {detail.documentCount} รายการ · อัปเดตล่าสุด{" "}
                      {formatDateTimeTh(detail.updatedAt)}
                    </CardDescription>
                  </div>

                  {detail.status === "ACTIVE" && canManageWorkspace && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isArchiving}
                          className="text-status-danger hover:bg-status-danger-soft hover:text-status-danger"
                        >
                          <Archive className="h-4 w-4" />
                          Archive
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            ยืนยัน Archive ประเภทเอกสาร &quot;{detail.name}&quot;
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            ตามกฎ BR-04 ระบบจะไม่ลบข้อมูลเอกสารเดิม ({detail.documentCount}{" "}
                            รายการ) แต่จะซ่อนประเภทเอกสารนี้จากการอัปโหลดงานใหม่
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                          <AlertDialogAction onClick={() => void handleArchive()}>
                            ยืนยัน Archive
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </CardHeader>

              <CardContent>
                <Tabs defaultValue="schema">
                  <TabsList className="w-full justify-start">
                    <TabsTrigger value="schema">
                      1. ข้อมูลทั่วไป & Field Schema ({editSchema.fields.length})
                    </TabsTrigger>
                    <TabsTrigger value="destination">
                      2. ปลายทาง & Excel Mapping
                    </TabsTrigger>
                    <TabsTrigger value="versions">
                      3. ประวัติเวอร์ชัน ({detail.versions.length})
                    </TabsTrigger>
                  </TabsList>

                  {/* TAB 1: General & Field Schema Builder */}
                  <TabsContent value="schema" className="space-y-5 pt-2">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="editTypeName">ชื่อประเภทเอกสาร</Label>
                        <Input
                          id="editTypeName"
                          value={editName}
                          disabled={!canManageWorkspace || detail.status === "ARCHIVED"}
                          onChange={(e) => setEditName(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="editDefaultMode">โหมดประมวลผลเริ่มต้น</Label>
                        <Select
                          value={editDefaultMode}
                          disabled={!canManageWorkspace || detail.status === "ARCHIVED"}
                          onValueChange={(v) =>
                            setEditDefaultMode(v as ProcessingMode)
                          }
                        >
                          <SelectTrigger id="editDefaultMode">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="OCR">OCR</SelectItem>
                            <SelectItem value="VISION">VISION</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor="editTypeDesc">คำอธิบาย</Label>
                        <Input
                          id="editTypeDesc"
                          value={editDescription}
                          disabled={!canManageWorkspace || detail.status === "ARCHIVED"}
                          onChange={(e) => setEditDescription(e.target.value)}
                        />
                      </div>
                    </div>

                    <Separator />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold">
                          Field Schema Builder (BR-03)
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          แก้ไข Schema จะสร้างเวอร์ชันใหม่ (v
                          {detail.currentVersion.versionNumber + 1})
                          โดยไม่กระทบเอกสารที่อัปโหลดไปแล้ว
                        </p>
                      </div>
                      {canManageWorkspace && detail.status === "ACTIVE" && (
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleAddField("string")}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            เพิ่มฟิลด์ทั่วไป
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleAddField("line_items")}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            เพิ่มตาราง line_items
                          </Button>
                        </div>
                      )}
                    </div>

                    {schemaIssues.length > 0 && (
                      <Alert variant="destructive">
                        <XCircle className="h-4 w-4" />
                        <AlertTitle>
                          พบข้อผิดพลาดใน Schema {schemaIssues.length} รายการ
                        </AlertTitle>
                        <AlertDescription>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4">
                            {schemaIssues.map((issue) => (
                              <li key={`${issue.path}-${issue.message}`}>
                                {issue.message}
                              </li>
                            ))}
                          </ul>
                        </AlertDescription>
                      </Alert>
                    )}

                    <div className="space-y-3">
                      {editSchema.fields.map((field, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-border bg-subtle/25 p-3.5"
                        >
                          <div className="grid gap-3 sm:grid-cols-12">
                            <div className="space-y-1 sm:col-span-3">
                              <Label className="text-[11px]">field_key (snake_case)</Label>
                              <Input
                                className="h-8 font-mono text-xs"
                                value={field.fieldKey}
                                disabled={
                                  !canManageWorkspace || detail.status === "ARCHIVED"
                                }
                                onChange={(e) =>
                                  handleUpdateField(idx, {
                                    ...field,
                                    fieldKey: e.target.value,
                                  })
                                }
                              />
                            </div>
                            <div className="space-y-1 sm:col-span-3">
                              <Label className="text-[11px]">ชื่อแสดงผล (Label)</Label>
                              <Input
                                className="h-8 text-xs"
                                value={field.label}
                                disabled={
                                  !canManageWorkspace || detail.status === "ARCHIVED"
                                }
                                onChange={(e) =>
                                  handleUpdateField(idx, {
                                    ...field,
                                    label: e.target.value,
                                  })
                                }
                              />
                            </div>
                            <div className="space-y-1 sm:col-span-3">
                              <Label className="text-[11px]">ชนิดข้อมูล</Label>
                              <Select
                                value={field.dataType}
                                disabled={
                                  !canManageWorkspace || detail.status === "ARCHIVED"
                                }
                                onValueChange={(v) =>
                                  handleChangeFieldType(idx, v as FieldDataType)
                                }
                              >
                                <SelectTrigger className="h-8 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {(
                                    [
                                      ...PRIMITIVE_FIELD_DATA_TYPES,
                                      "line_items",
                                    ] as FieldDataType[]
                                  ).map((t) => (
                                    <SelectItem key={t} value={t}>
                                      {FIELD_TYPE_LABELS[t]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="flex items-end justify-between gap-2 sm:col-span-3">
                              <div className="flex items-center gap-2 pb-1">
                                <Switch
                                  checked={field.required}
                                  disabled={
                                    !canManageWorkspace ||
                                    detail.status === "ARCHIVED"
                                  }
                                  onCheckedChange={(checked) =>
                                    handleUpdateField(idx, {
                                      ...field,
                                      required: checked,
                                    })
                                  }
                                  aria-label={`บังคับกรอก ${field.label}`}
                                />
                                <span className="text-xs font-medium">บังคับ</span>
                              </div>
                              {canManageWorkspace && detail.status === "ACTIVE" && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-muted-foreground hover:text-status-danger"
                                  onClick={() => handleRemoveField(idx)}
                                  aria-label={`ลบฟิลด์ ${field.label}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </div>

                          {/* Nested 1-level line_items sub-fields */}
                          {field.dataType === "line_items" && (
                            <div className="mt-3 rounded-md border border-border bg-surface p-3">
                              <div className="mb-2 flex items-center justify-between">
                                <p className="text-xs font-semibold text-muted-foreground">
                                  คอลัมน์ย่อยภายใน{" "}
                                  <code className="text-foreground">
                                    {field.fieldKey}
                                  </code>{" "}
                                  (ซ้อนได้ 1 ระดับ)
                                </p>
                                {canManageWorkspace && detail.status === "ACTIVE" && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-[11px]"
                                    onClick={() => handleAddLineItemSubField(idx)}
                                  >
                                    <Plus className="h-3 w-3" />
                                    เพิ่มคอลัมน์ย่อย
                                  </Button>
                                )}
                              </div>
                              <div className="space-y-2">
                                {field.itemFields.map((sub, subIdx) => (
                                  <div
                                    key={subIdx}
                                    className="grid items-center gap-2 sm:grid-cols-12"
                                  >
                                    <Input
                                      className="h-8 font-mono text-xs sm:col-span-3"
                                      value={sub.fieldKey}
                                      disabled={
                                        !canManageWorkspace ||
                                        detail.status === "ARCHIVED"
                                      }
                                      onChange={(e) =>
                                        handleUpdateLineItemSubField(idx, subIdx, {
                                          ...sub,
                                          fieldKey: e.target.value,
                                        })
                                      }
                                      placeholder="item_key"
                                    />
                                    <Input
                                      className="h-8 text-xs sm:col-span-4"
                                      value={sub.label}
                                      disabled={
                                        !canManageWorkspace ||
                                        detail.status === "ARCHIVED"
                                      }
                                      onChange={(e) =>
                                        handleUpdateLineItemSubField(idx, subIdx, {
                                          ...sub,
                                          label: e.target.value,
                                        })
                                      }
                                      placeholder="ชื่อคอลัมน์"
                                    />
                                    <Select
                                      value={sub.dataType}
                                      disabled={
                                        !canManageWorkspace ||
                                        detail.status === "ARCHIVED"
                                      }
                                      onValueChange={(v) =>
                                        handleUpdateLineItemSubField(idx, subIdx, {
                                          ...sub,
                                          dataType: v as PrimitiveFieldDataType,
                                        })
                                      }
                                    >
                                      <SelectTrigger className="h-8 text-xs sm:col-span-3">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {PRIMITIVE_FIELD_DATA_TYPES.map((pt) => (
                                          <SelectItem key={pt} value={pt}>
                                            {pt}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <div className="flex items-center justify-end gap-1.5 sm:col-span-2">
                                      <Switch
                                        checked={sub.required}
                                        disabled={
                                          !canManageWorkspace ||
                                          detail.status === "ARCHIVED"
                                        }
                                        onCheckedChange={(checked) =>
                                          handleUpdateLineItemSubField(idx, subIdx, {
                                            ...sub,
                                            required: checked,
                                          })
                                        }
                                        aria-label={`บังคับกรอก ${sub.label}`}
                                      />
                                      {canManageWorkspace &&
                                        detail.status === "ACTIVE" && (
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 text-muted-foreground hover:text-status-danger"
                                            onClick={() =>
                                              handleRemoveLineItemSubField(
                                                idx,
                                                subIdx
                                              )
                                            }
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </Button>
                                        )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end pt-2">
                      <Button
                        onClick={() => void handleSaveSchema()}
                        disabled={
                          !canManageWorkspace ||
                          detail.status === "ARCHIVED" ||
                          schemaIssues.length > 0 ||
                          isSavingSchema
                        }
                      >
                        {isSavingSchema ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        บันทึก Schema & ข้อมูลทั่วไป
                      </Button>
                    </div>
                  </TabsContent>

                  {/* TAB 2: Destinations & Excel Mapping */}
                  <TabsContent value="destination" className="space-y-5 pt-2">
                    {/* Destination Toggles (BR-05) */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3.5">
                        <div className="flex items-start gap-2.5">
                          <Database className="mt-0.5 h-4 w-4 text-status-success" />
                          <div>
                            <p className="text-sm font-semibold">Dynamic JSON DB</p>
                            <p className="text-xs text-muted-foreground">
                              บันทึกข้อมูลที่ Approve แล้วลงตารางกลาง SQL Server
                              (BR-06)
                            </p>
                          </div>
                        </div>
                        <Switch
                          checked={enableDb}
                          disabled={!canManageWorkspace}
                          onCheckedChange={setEnableDb}
                          aria-label="เปิดปลายทาง Dynamic JSON DB"
                        />
                      </div>

                      <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3.5">
                        <div className="flex items-start gap-2.5">
                          <FileSpreadsheet className="mt-0.5 h-4 w-4 text-status-info" />
                          <div>
                            <p className="text-sm font-semibold">
                              Excel Template (.xlsx)
                            </p>
                            <p className="text-xs text-muted-foreground">
                              ส่งออกข้อมูลลงเทมเพลตแบบ Single-cell และ Row-repeat
                              (BR-07)
                            </p>
                          </div>
                        </div>
                        <Switch
                          checked={enableExcel}
                          disabled={!canManageWorkspace}
                          onCheckedChange={setEnableExcel}
                          aria-label="เปิดปลายทาง Excel Template"
                        />
                      </div>
                    </div>

                    {!enableDb && !enableExcel && (
                      <Alert variant="destructive">
                        <AlertTriangle className="h-4 w-4" />
                        <AlertTitle>ต้องเปิดปลายทางอย่างน้อย 1 แบบ (BR-05)</AlertTitle>
                        <AlertDescription>
                          กรุณาเปิดใช้งาน Dynamic JSON DB หรือ Excel Template อย่างน้อยหนึ่งรายการ
                        </AlertDescription>
                      </Alert>
                    )}

                    {/* Excel Template & Mapping Configuration */}
                    {enableExcel && (
                      <div className="space-y-4 rounded-lg border border-border bg-subtle/20 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold">
                              1. ไฟล์ Excel Template (.xlsx ≤ 10 MB)
                            </h4>
                            <p className="text-xs text-muted-foreground">
                              ระบบจะอ่านรายชื่อชีตและตำแหน่งเซลล์สูตร (Formula Cells) เพื่อป้องกันการ Map ทับสูตร
                            </p>
                          </div>
                          {canManageWorkspace && (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                ref={fileInputRef}
                                type="file"
                                accept=".xlsx"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) void handleUploadTemplateFile(f);
                                  e.target.value = "";
                                }}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isUploadingTemplate}
                                onClick={() => fileInputRef.current?.click()}
                              >
                                {isUploadingTemplate ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Upload className="h-4 w-4" />
                                )}
                                อัปโหลด .xlsx
                              </Button>
                              {apiMode === "mock" && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={isUploadingTemplate}
                                  onClick={() =>
                                    void handleMockUploadSampleTemplate()
                                  }
                                >
                                  จำลองอัปโหลดเทมเพลตตัวอย่าง
                                </Button>
                              )}
                            </div>
                          )}
                        </div>

                        {detail.excelTemplates.length === 0 ? (
                          <Alert variant="warning">
                            <AlertTriangle className="h-4 w-4" />
                            <AlertTitle>ยังไม่มีไฟล์ Excel Template</AlertTitle>
                            <AlertDescription>
                              กรุณาอัปโหลดไฟล์ .xlsx ก่อนกำหนดพิกัด Cell Mapping
                            </AlertDescription>
                          </Alert>
                        ) : (
                          <>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5">
                                <Label>เลือก Template Version</Label>
                                <Select
                                  value={selectedTemplateId ?? ""}
                                  disabled={!canManageWorkspace}
                                  onValueChange={(tplId) => {
                                    setSelectedTemplateId(tplId);
                                    const tpl = detail.excelTemplates.find(
                                      (t) => t.excelTemplateId === tplId
                                    );
                                    setExcelMapping((prev) => ({
                                      ...prev,
                                      sheetName:
                                        tpl?.sheets[0]?.name ?? prev.sheetName,
                                    }));
                                  }}
                                >
                                  <SelectTrigger>
                                    <SelectValue placeholder="เลือกไฟล์เทมเพลต" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {detail.excelTemplates.map((tpl) => (
                                      <SelectItem
                                        key={tpl.excelTemplateId}
                                        value={tpl.excelTemplateId}
                                      >
                                        v{tpl.versionNumber} · {tpl.fileName} (
                                        {formatBytes(tpl.fileSizeBytes)})
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>

                              <div className="space-y-1.5">
                                <Label>เลือกชีตปลายทาง (Sheet)</Label>
                                <Select
                                  value={excelMapping.sheetName}
                                  disabled={
                                    !canManageWorkspace || !selectedTemplate
                                  }
                                  onValueChange={(sheetName) =>
                                    setExcelMapping({
                                      ...excelMapping,
                                      sheetName,
                                    })
                                  }
                                >
                                  <SelectTrigger>
                                    <SelectValue placeholder="เลือกชีต" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {(selectedTemplate?.sheets ?? []).map((sh) => (
                                      <SelectItem key={sh.name} value={sh.name}>
                                        {sh.name} (Formula: {sh.formulaCells.length}{" "}
                                        เซลล์)
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>

                            {/* Formula Cell Protection Indicator */}
                            {selectedSheetMeta && (
                              <div className="flex flex-wrap items-center gap-2 rounded-md border border-status-warning/30 bg-status-warning-soft/70 px-3 py-2 text-xs">
                                <span className="font-semibold text-status-warning">
                                  เซลล์สูตรที่ห้าม Map ทับ (Protected formulaCells):
                                </span>
                                {selectedSheetMeta.formulaCells.length === 0 ? (
                                  <span className="text-muted-foreground">ไม่มี</span>
                                ) : (
                                  selectedSheetMeta.formulaCells.map((cell) => (
                                    <Badge
                                      key={cell}
                                      variant="warning"
                                      className="font-mono"
                                    >
                                      {cell}
                                    </Badge>
                                  ))
                                )}
                              </div>
                            )}

                            {/* Live Conflict / Formula Collision Alert */}
                            {excelErrorEntries.length > 0 ? (
                              <Alert variant="destructive">
                                <XCircle className="h-4 w-4" />
                                <AlertTitle>
                                  พบข้อผิดพลาด Excel Mapping ({excelValidation.errorCode}) — ล็อกปุ่มบันทึกแล้ว
                                </AlertTitle>
                                <AlertDescription>
                                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                                    {excelErrorEntries.flatMap(([key, msgs]) =>
                                      msgs.map((m) => (
                                        <li key={`${key}-${m}`}>{m}</li>
                                      ))
                                    )}
                                  </ul>
                                </AlertDescription>
                              </Alert>
                            ) : (
                              <Alert variant="success">
                                <CheckCircle2 className="h-4 w-4" />
                                <AlertTitle>
                                  ตรวจสอบ Excel Mapping ผ่าน (ไม่พบ Cell ซ้ำหรือทับสูตร)
                                </AlertTitle>
                              </Alert>
                            )}

                            {/* Single-Cell Mappings */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                  2. Single-Cell Mapping (เช่น B2, E2)
                                </h5>
                                {canManageWorkspace && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs"
                                    onClick={handleAddSingleCellMapping}
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    เพิ่ม Single-Cell
                                  </Button>
                                )}
                              </div>

                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead className="w-32">พิกัด Cell</TableHead>
                                    <TableHead>ฟิลด์ต้นทาง (fieldKey)</TableHead>
                                    <TableHead className="w-16 text-right">ลบ</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {excelMapping.singleCellMappings.length === 0 ? (
                                    <TableRow>
                                      <TableCell
                                        colSpan={3}
                                        className="text-center text-xs text-muted-foreground"
                                      >
                                        ยังไม่มี Single-Cell Mapping
                                      </TableCell>
                                    </TableRow>
                                  ) : (
                                    excelMapping.singleCellMappings.map((m, idx) => (
                                      <TableRow key={idx}>
                                        <TableCell>
                                          <Input
                                            className="h-8 font-mono text-xs uppercase"
                                            value={m.cell}
                                            placeholder="B2"
                                            disabled={!canManageWorkspace}
                                            onChange={(e) => {
                                              const next = [
                                                ...excelMapping.singleCellMappings,
                                              ];
                                              next[idx] = {
                                                ...m,
                                                cell: e.target.value.toUpperCase(),
                                              };
                                              setExcelMapping({
                                                ...excelMapping,
                                                singleCellMappings: next,
                                              });
                                            }}
                                          />
                                        </TableCell>
                                        <TableCell>
                                          <Select
                                            value={m.fieldKey}
                                            disabled={!canManageWorkspace}
                                            onValueChange={(fieldKey) => {
                                              const next = [
                                                ...excelMapping.singleCellMappings,
                                              ];
                                              next[idx] = { ...m, fieldKey };
                                              setExcelMapping({
                                                ...excelMapping,
                                                singleCellMappings: next,
                                              });
                                            }}
                                          >
                                            <SelectTrigger className="h-8 text-xs">
                                              <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {scalarFields.map((sf) => (
                                                <SelectItem
                                                  key={sf.fieldKey}
                                                  value={sf.fieldKey}
                                                >
                                                  {sf.label} ({sf.fieldKey})
                                                </SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        </TableCell>
                                        <TableCell className="text-right">
                                          {canManageWorkspace && (
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="icon"
                                              className="h-7 w-7 text-muted-foreground hover:text-status-danger"
                                              onClick={() =>
                                                setExcelMapping({
                                                  ...excelMapping,
                                                  singleCellMappings:
                                                    excelMapping.singleCellMappings.filter(
                                                      (_, i) => i !== idx
                                                    ),
                                                })
                                              }
                                            >
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                          )}
                                        </TableCell>
                                      </TableRow>
                                    ))
                                  )}
                                </TableBody>
                              </Table>
                            </div>

                            {/* Row-Repeat Mappings */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                  3. Row-Repeat Mapping (ตาราง line_items เช่น A10:D10)
                                </h5>
                                {canManageWorkspace && lineItemFields.length > 0 && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs"
                                    onClick={handleAddRowRepeatMapping}
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    เพิ่ม Row-Repeat
                                  </Button>
                                )}
                              </div>

                              {excelMapping.rowRepeatMappings.length === 0 ? (
                                <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                                  {lineItemFields.length === 0
                                    ? "Schema ปัจจุบันไม่มีฟิลด์ line_items"
                                    : "ยังไม่มี Row-Repeat Mapping"}
                                </p>
                              ) : (
                                excelMapping.rowRepeatMappings.map((rr, rrIdx) => {
                                  const arrayField = lineItemFields.find(
                                    (f) => f.fieldKey === rr.arrayFieldKey
                                  );
                                  return (
                                    <div
                                      key={rrIdx}
                                      className="space-y-3 rounded-md border border-border bg-surface p-3"
                                    >
                                      <div className="grid gap-3 sm:grid-cols-12">
                                        <div className="space-y-1 sm:col-span-5">
                                          <Label className="text-[11px]">
                                            ฟิลด์ตาราง (arrayFieldKey)
                                          </Label>
                                          <Select
                                            value={rr.arrayFieldKey}
                                            disabled={!canManageWorkspace}
                                            onValueChange={(arrayFieldKey) => {
                                              const next = [
                                                ...excelMapping.rowRepeatMappings,
                                              ];
                                              next[rrIdx] = { ...rr, arrayFieldKey };
                                              setExcelMapping({
                                                ...excelMapping,
                                                rowRepeatMappings: next,
                                              });
                                            }}
                                          >
                                            <SelectTrigger className="h-8 text-xs">
                                              <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {lineItemFields.map((lf) => (
                                                <SelectItem
                                                  key={lf.fieldKey}
                                                  value={lf.fieldKey}
                                                >
                                                  {lf.label} ({lf.fieldKey})
                                                </SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        </div>

                                        <div className="space-y-1 sm:col-span-2">
                                          <Label className="text-[11px]">
                                            แถวเริ่มต้น (startRow)
                                          </Label>
                                          <Input
                                            type="number"
                                            min={1}
                                            className="h-8 font-mono text-xs tabular-nums"
                                            value={rr.startRow}
                                            disabled={!canManageWorkspace}
                                            onChange={(e) => {
                                              const next = [
                                                ...excelMapping.rowRepeatMappings,
                                              ];
                                              next[rrIdx] = {
                                                ...rr,
                                                startRow:
                                                  Number.parseInt(
                                                    e.target.value,
                                                    10
                                                  ) || 1,
                                              };
                                              setExcelMapping({
                                                ...excelMapping,
                                                rowRepeatMappings: next,
                                              });
                                            }}
                                          />
                                        </div>

                                        <div className="space-y-1 sm:col-span-4">
                                          <Label className="text-[11px]">
                                            โหมดเขียนแถว
                                          </Label>
                                          <Select
                                            value={rr.insertMode}
                                            disabled={!canManageWorkspace}
                                            onValueChange={(mode) => {
                                              const next = [
                                                ...excelMapping.rowRepeatMappings,
                                              ];
                                              next[rrIdx] = {
                                                ...rr,
                                                insertMode: mode as
                                                  | "INSERT_ROWS"
                                                  | "OVERWRITE_ROWS",
                                              };
                                              setExcelMapping({
                                                ...excelMapping,
                                                rowRepeatMappings: next,
                                              });
                                            }}
                                          >
                                            <SelectTrigger className="h-8 text-xs">
                                              <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                              <SelectItem value="INSERT_ROWS">
                                                INSERT_ROWS (แทรกแถว+เลื่อนสูตร)
                                              </SelectItem>
                                              <SelectItem value="OVERWRITE_ROWS">
                                                OVERWRITE_ROWS
                                              </SelectItem>
                                            </SelectContent>
                                          </Select>
                                        </div>

                                        <div className="flex items-end justify-end sm:col-span-1">
                                          {canManageWorkspace && (
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="icon"
                                              className="h-8 w-8 text-muted-foreground hover:text-status-danger"
                                              onClick={() =>
                                                setExcelMapping({
                                                  ...excelMapping,
                                                  rowRepeatMappings:
                                                    excelMapping.rowRepeatMappings.filter(
                                                      (_, i) => i !== rrIdx
                                                    ),
                                                })
                                              }
                                            >
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                          )}
                                        </div>
                                      </div>

                                      <div className="space-y-2">
                                        {rr.columns.map((col, colIdx) => (
                                          <div
                                            key={colIdx}
                                            className="grid items-center gap-2 sm:grid-cols-12"
                                          >
                                            <div className="sm:col-span-3">
                                              <Input
                                                className="h-8 font-mono text-xs uppercase"
                                                value={col.column}
                                                disabled={!canManageWorkspace}
                                                placeholder="A"
                                                onChange={(e) => {
                                                  const nextRows = [
                                                    ...excelMapping.rowRepeatMappings,
                                                  ];
                                                  const nextCols = [...rr.columns];
                                                  nextCols[colIdx] = {
                                                    ...col,
                                                    column:
                                                      e.target.value.toUpperCase(),
                                                  };
                                                  nextRows[rrIdx] = {
                                                    ...rr,
                                                    columns: nextCols,
                                                  };
                                                  setExcelMapping({
                                                    ...excelMapping,
                                                    rowRepeatMappings: nextRows,
                                                  });
                                                }}
                                              />
                                            </div>
                                            <div className="font-mono text-xs text-muted-foreground sm:col-span-2">
                                              → {col.column}
                                              {rr.startRow}
                                            </div>
                                            <div className="sm:col-span-6">
                                              <Select
                                                value={col.itemFieldKey}
                                                disabled={!canManageWorkspace}
                                                onValueChange={(itemFieldKey) => {
                                                  const nextRows = [
                                                    ...excelMapping.rowRepeatMappings,
                                                  ];
                                                  const nextCols = [...rr.columns];
                                                  nextCols[colIdx] = {
                                                    ...col,
                                                    itemFieldKey,
                                                  };
                                                  nextRows[rrIdx] = {
                                                    ...rr,
                                                    columns: nextCols,
                                                  };
                                                  setExcelMapping({
                                                    ...excelMapping,
                                                    rowRepeatMappings: nextRows,
                                                  });
                                                }}
                                              >
                                                <SelectTrigger className="h-8 text-xs">
                                                  <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                  {(
                                                    arrayField?.itemFields ?? []
                                                  ).map((itemF) => (
                                                    <SelectItem
                                                      key={itemF.fieldKey}
                                                      value={itemF.fieldKey}
                                                    >
                                                      {itemF.label} (
                                                      {itemF.fieldKey})
                                                    </SelectItem>
                                                  ))}
                                                </SelectContent>
                                              </Select>
                                            </div>
                                            <div className="text-right sm:col-span-1">
                                              {canManageWorkspace && (
                                                <Button
                                                  type="button"
                                                  variant="ghost"
                                                  size="icon"
                                                  className="h-7 w-7 text-muted-foreground hover:text-status-danger"
                                                  onClick={() => {
                                                    const nextRows = [
                                                      ...excelMapping.rowRepeatMappings,
                                                    ];
                                                    nextRows[rrIdx] = {
                                                      ...rr,
                                                      columns: rr.columns.filter(
                                                        (_, i) => i !== colIdx
                                                      ),
                                                    };
                                                    setExcelMapping({
                                                      ...excelMapping,
                                                      rowRepeatMappings: nextRows,
                                                    });
                                                  }}
                                                >
                                                  <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                              )}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    <div className="flex justify-end pt-2">
                      <Button
                        onClick={() => void handleSaveDestination()}
                        disabled={!canSaveDestination || isSavingDestination}
                      >
                        {isSavingDestination ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        บันทึกปลายทาง & Excel Mapping
                      </Button>
                    </div>
                  </TabsContent>

                  {/* TAB 3: Immutable Version History */}
                  <TabsContent value="versions" className="pt-2">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>เวอร์ชัน</TableHead>
                          <TableHead>จำนวนฟิลด์</TableHead>
                          <TableHead>Schema Hash</TableHead>
                          <TableHead>ผู้สร้าง</TableHead>
                          <TableHead>เวลาสร้าง</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detail.versions.map((ver) => (
                          <TableRow key={ver.documentTypeVersionId}>
                            <TableCell className="font-mono font-semibold">
                              v{ver.versionNumber}
                              {ver.documentTypeVersionId ===
                                detail.currentVersion.documentTypeVersionId && (
                                <Badge variant="success" className="ml-2">
                                  Current
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {ver.fieldCount} ฟิลด์
                            </TableCell>
                            <TableCell className="font-mono text-xs text-muted-foreground">
                              {ver.schemaHash.slice(0, 12)}…
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {ver.createdByActor}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {formatDateTimeTh(ver.createdAt)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <History className="h-3.5 w-3.5" />
                      เวอร์ชัน Schema เป็นแบบ Immutable เพื่อไม่ให้กระทบเอกสารเก่าที่ผูกกับเวอร์ชันก่อนหน้า (BR-04)
                    </p>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
