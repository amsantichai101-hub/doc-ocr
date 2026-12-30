import type { ProcessingMode } from "./common";

export const DOCUMENT_TYPE_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type DocumentTypeStatus = (typeof DOCUMENT_TYPE_STATUSES)[number];

export const PRIMITIVE_FIELD_DATA_TYPES = [
  "string",
  "number",
  "date",
  "boolean",
] as const;

export type PrimitiveFieldDataType =
  (typeof PRIMITIVE_FIELD_DATA_TYPES)[number];

export type FieldDataType = PrimitiveFieldDataType | "line_items";

export interface ScalarFieldDefinition {
  fieldKey: string;
  label: string;
  dataType: PrimitiveFieldDataType;
  required: boolean;
  description?: string;
  formatHint?: string;
}

export interface LineItemsFieldDefinition {
  fieldKey: string;
  label: string;
  dataType: "line_items";
  required: boolean;
  description?: string;
  itemFields: ScalarFieldDefinition[];
}

export type SchemaFieldDefinition =
  | ScalarFieldDefinition
  | LineItemsFieldDefinition;

export interface DocumentTypeSchema {
  schemaVersion: 1;
  fields: SchemaFieldDefinition[];
}

export interface ExcelSheetMetadata {
  name: string;
  formulaCells: string[];
}

export interface ExcelTemplateDto {
  excelTemplateId: string;
  documentTypeId: string;
  versionNumber: number;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  sheets: ExcelSheetMetadata[];
  uploadedByActor: string;
  uploadedAt: string;
}

export interface SingleCellMapping {
  cell: string;
  fieldKey: string;
}

export interface RowRepeatColumnMapping {
  column: string;
  itemFieldKey: string;
}

export interface RowRepeatMapping {
  arrayFieldKey: string;
  startRow: number;
  insertMode: "INSERT_ROWS" | "OVERWRITE_ROWS";
  columns: RowRepeatColumnMapping[];
}

export interface ExcelMappingConfig {
  sheetName: string;
  singleCellMappings: SingleCellMapping[];
  rowRepeatMappings: RowRepeatMapping[];
}

export interface OutputDestinationConfigDto {
  destinationConfigId: string;
  documentTypeVersionId: string;
  enableDynamicJsonDb: boolean;
  enableExcelExport: boolean;
  excelTemplateId: string | null;
  excelMapping: ExcelMappingConfig | null;
  updatedByActor: string;
  updatedAt: string;
}

export interface DocumentTypeVersionSummaryDto {
  documentTypeVersionId: string;
  versionNumber: number;
  schemaHash: string;
  fieldCount: number;
  createdByActor: string;
  createdAt: string;
}

export interface DocumentTypeVersionDto extends DocumentTypeVersionSummaryDto {
  documentTypeId: string;
  schema: DocumentTypeSchema;
}

export interface DocumentTypeSummaryDto {
  documentTypeId: string;
  workspaceId: string;
  name: string;
  description: string | null;
  defaultProcessingMode: ProcessingMode;
  status: DocumentTypeStatus;
  currentVersionId: string;
  currentVersionNumber: number;
  fieldCount: number;
  documentCount: number;
  enableDynamicJsonDb: boolean;
  enableExcelExport: boolean;
  updatedAt: string;
  rowVersion: string;
}

export interface DocumentTypeDetailDto {
  documentTypeId: string;
  workspaceId: string;
  name: string;
  description: string | null;
  defaultProcessingMode: ProcessingMode;
  status: DocumentTypeStatus;
  documentCount: number;
  currentVersion: DocumentTypeVersionDto;
  destination: OutputDestinationConfigDto;
  versions: DocumentTypeVersionSummaryDto[];
  excelTemplates: ExcelTemplateDto[];
  createdByActor: string;
  createdAt: string;
  updatedAt: string;
  rowVersion: string;
}

export interface CreateDocumentTypeRequest {
  name: string;
  description?: string | null;
  defaultProcessingMode: ProcessingMode;
  schema: DocumentTypeSchema;
  destination: {
    enableDynamicJsonDb: boolean;
    enableExcelExport: boolean;
  };
}

export interface UpdateDocumentTypeRequest {
  name: string;
  description?: string | null;
  defaultProcessingMode: ProcessingMode;
  schema?: DocumentTypeSchema;
  rowVersion: string;
}

export interface UpdateDestinationRequest {
  enableDynamicJsonDb: boolean;
  enableExcelExport: boolean;
  excelTemplateId?: string | null;
  excelMapping?: ExcelMappingConfig | null;
}

export const SCHEMA_PATTERNS = {
  FIELD_KEY: /^[a-z][a-z0-9_]{0,63}$/,
  EXCEL_CELL: /^[A-Z]{1,3}[1-9][0-9]*$/,
  EXCEL_COLUMN: /^[A-Z]{1,3}$/,
} as const;
