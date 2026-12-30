import {
  SCHEMA_PATTERNS,
  type CompareFieldDiffDto,
  type CompareLineItemDiffDto,
  type DocumentTypeSchema,
  type ExcelMappingConfig,
  type ExcelSheetMetadata,
  type ExtractedDataMap,
  type ExtractedLineItem,
  type JsonObject,
  type JsonPrimitive,
  type JsonValue,
  type ScalarFieldDefinition,
  type ValidationIssueDto,
  type ValidationSummaryDto,
} from "@/lib/contracts";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isEmptyPrimitive(value: JsonPrimitive | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim().length === 0;
  return false;
}

function validateScalarValue(
  field: ScalarFieldDefinition,
  value: JsonPrimitive | undefined,
  path: string
): ValidationIssueDto | null {
  if (isEmptyPrimitive(value)) {
    if (field.required) {
      return {
        fieldKey: field.fieldKey,
        path,
        code: "REQUIRED",
        message: `กรุณากรอก "${field.label}"`,
      };
    }
    return null;
  }

  switch (field.dataType) {
    case "string":
      if (typeof value !== "string") {
        return {
          fieldKey: field.fieldKey,
          path,
          code: "INVALID_TYPE",
          message: `"${field.label}" ต้องเป็นข้อความ`,
        };
      }
      return null;
    case "number":
      if (typeof value !== "number" || Number.isNaN(value)) {
        return {
          fieldKey: field.fieldKey,
          path,
          code: "INVALID_TYPE",
          message: `"${field.label}" ต้องเป็นตัวเลข`,
        };
      }
      return null;
    case "boolean":
      if (typeof value !== "boolean") {
        return {
          fieldKey: field.fieldKey,
          path,
          code: "INVALID_TYPE",
          message: `"${field.label}" ต้องเป็นค่าจริง/เท็จ`,
        };
      }
      return null;
    case "date":
      if (typeof value !== "string" || !ISO_DATE_REGEX.test(value)) {
        return {
          fieldKey: field.fieldKey,
          path,
          code: "INVALID_DATE",
          message: `"${field.label}" ต้องอยู่ในรูปแบบ YYYY-MM-DD`,
        };
      }
      return null;
    default: {
      const _exhaustive: never = field.dataType;
      return _exhaustive;
    }
  }
}

export function validateExtractedData(
  schema: DocumentTypeSchema,
  data: ExtractedDataMap
): ValidationSummaryDto {
  const errors: ValidationIssueDto[] = [];

  for (const field of schema.fields) {
    const rawValue = data[field.fieldKey];

    if (field.dataType === "line_items") {
      if (!Array.isArray(rawValue)) {
        if (field.required) {
          errors.push({
            fieldKey: field.fieldKey,
            path: field.fieldKey,
            code: "REQUIRED",
            message: `กรุณาระบุรายการใน "${field.label}" อย่างน้อย 1 แถว`,
          });
        }
        continue;
      }

      if (field.required && rawValue.length === 0) {
        errors.push({
          fieldKey: field.fieldKey,
          path: field.fieldKey,
          code: "REQUIRED",
          message: `กรุณาระบุรายการใน "${field.label}" อย่างน้อย 1 แถว`,
        });
        continue;
      }

      rawValue.forEach((row: ExtractedLineItem, index: number) => {
        for (const itemField of field.itemFields) {
          const issue = validateScalarValue(
            itemField,
            row[itemField.fieldKey],
            `${field.fieldKey}[${index}].${itemField.fieldKey}`
          );
          if (issue) {
            errors.push(issue);
          }
        }
      });
    } else {
      if (Array.isArray(rawValue)) {
        errors.push({
          fieldKey: field.fieldKey,
          path: field.fieldKey,
          code: "INVALID_TYPE",
          message: `"${field.label}" ไม่สามารถเป็นรายการย่อยได้`,
        });
        continue;
      }
      const issue = validateScalarValue(field, rawValue, field.fieldKey);
      if (issue) {
        errors.push(issue);
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

export interface ExcelMappingValidationResult {
  isValid: boolean;
  errorCode: "EXCEL_MAPPING_INVALID" | "EXCEL_FORMULA_CELL_PROTECTED" | null;
  errors: Record<string, string[]>;
}

export function validateExcelMapping(
  schema: DocumentTypeSchema,
  sheets: ExcelSheetMetadata[],
  mapping: ExcelMappingConfig
): ExcelMappingValidationResult {
  const errors: Record<string, string[]> = {};
  const addError = (key: string, msg: string): void => {
    const existing = errors[key] ?? [];
    existing.push(msg);
    errors[key] = existing;
  };

  let hasFormulaCollision = false;

  const targetSheet = sheets.find((s) => s.name === mapping.sheetName);
  if (!targetSheet) {
    addError(
      "sheetName",
      `ไม่พบชีต "${mapping.sheetName}" ในไฟล์ Excel Template`
    );
    return {
      isValid: false,
      errorCode: "EXCEL_MAPPING_INVALID",
      errors,
    };
  }

  const formulaCellSet = new Set(
    targetSheet.formulaCells.map((c) => c.toUpperCase())
  );
  const scalarFieldKeys = new Set(
    schema.fields
      .filter((f) => f.dataType !== "line_items")
      .map((f) => f.fieldKey)
  );
  const lineItemFieldsByKey = new Map(
    schema.fields
      .filter((f) => f.dataType === "line_items")
      .map((f) => [f.fieldKey, new Set(f.itemFields.map((i) => i.fieldKey))])
  );

  const usedCells = new Set<string>();

  for (const single of mapping.singleCellMappings) {
    const normalizedCell = single.cell.trim().toUpperCase();
    if (!SCHEMA_PATTERNS.EXCEL_CELL.test(normalizedCell)) {
      addError(
        `singleCell:${single.cell}`,
        `พิกัดเซลล์ "${single.cell}" ไม่ถูกต้อง (ตัวอย่าง: B2)`
      );
      continue;
    }
    if (!scalarFieldKeys.has(single.fieldKey)) {
      addError(
        `singleCell:${normalizedCell}`,
        `ไม่พบฟิลด์ "${single.fieldKey}" ใน Schema ปัจจุบัน`
      );
    }
    if (usedCells.has(normalizedCell)) {
      addError(
        `singleCell:${normalizedCell}`,
        `พิกัดเซลล์ ${normalizedCell} ถูกกำหนดซ้ำ (BR-07)`
      );
    } else {
      usedCells.add(normalizedCell);
    }
    if (formulaCellSet.has(normalizedCell)) {
      hasFormulaCollision = true;
      addError(
        `singleCell:${normalizedCell}`,
        `ห้าม Map ทับเซลล์สูตร ${normalizedCell} ในเทมเพลต (BR-07)`
      );
    }
  }

  for (const repeat of mapping.rowRepeatMappings) {
    const itemKeySet = lineItemFieldsByKey.get(repeat.arrayFieldKey);
    if (!itemKeySet) {
      addError(
        `rowRepeat:${repeat.arrayFieldKey}`,
        `ไม่พบฟิลด์ line_items "${repeat.arrayFieldKey}" ใน Schema ปัจจุบัน`
      );
      continue;
    }
    if (!Number.isInteger(repeat.startRow) || repeat.startRow < 1) {
      addError(
        `rowRepeat:${repeat.arrayFieldKey}`,
        `startRow ต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป`
      );
    }

    const usedColumns = new Set<string>();
    for (const col of repeat.columns) {
      const normalizedCol = col.column.trim().toUpperCase();
      if (!SCHEMA_PATTERNS.EXCEL_COLUMN.test(normalizedCol)) {
        addError(
          `rowRepeat:${repeat.arrayFieldKey}:${col.column}`,
          `คอลัมน์ "${col.column}" ไม่ถูกต้อง (ตัวอย่าง: A, B, AA)`
        );
        continue;
      }
      if (!itemKeySet.has(col.itemFieldKey)) {
        addError(
          `rowRepeat:${repeat.arrayFieldKey}:${normalizedCol}`,
          `ไม่พบฟิลด์ย่อย "${col.itemFieldKey}" ใน ${repeat.arrayFieldKey}`
        );
      }
      if (usedColumns.has(normalizedCol)) {
        addError(
          `rowRepeat:${repeat.arrayFieldKey}:${normalizedCol}`,
          `คอลัมน์ ${normalizedCol} ถูกกำหนดซ้ำใน Row-Repeat`
        );
      } else {
        usedColumns.add(normalizedCol);
      }

      const startCell = `${normalizedCol}${repeat.startRow}`;
      if (usedCells.has(startCell)) {
        addError(
          `rowRepeat:${startCell}`,
          `เซลล์เริ่มต้น ${startCell} ชนกับ Single-Cell Mapping`
        );
      }
      if (formulaCellSet.has(startCell)) {
        hasFormulaCollision = true;
        addError(
          `rowRepeat:${startCell}`,
          `ห้าม Map ทับเซลล์สูตร ${startCell} ในเทมเพลต (BR-07)`
        );
      }
    }
  }

  const hasAnyError = Object.keys(errors).length > 0;
  return {
    isValid: !hasAnyError,
    errorCode: !hasAnyError
      ? null
      : hasFormulaCollision
        ? "EXCEL_FORMULA_CELL_PROTECTED"
        : "EXCEL_MAPPING_INVALID",
    errors,
  };
}

export function computeRunDiffs(
  schema: DocumentTypeSchema,
  leftData: ExtractedDataMap | null,
  rightData: ExtractedDataMap | null
): {
  fieldDiffs: CompareFieldDiffDto[];
  lineItemDiffs: CompareLineItemDiffDto[];
} {
  const fieldDiffs: CompareFieldDiffDto[] = [];
  const lineItemDiffs: CompareLineItemDiffDto[] = [];

  for (const field of schema.fields) {
    const leftVal: JsonValue = (leftData?.[field.fieldKey] ?? null) as JsonValue;
    const rightVal: JsonValue = (rightData?.[field.fieldKey] ?? null) as JsonValue;

    if (field.dataType === "line_items") {
      const leftRows = Array.isArray(leftData?.[field.fieldKey])
        ? (leftData?.[field.fieldKey] as ExtractedLineItem[])
        : [];
      const rightRows = Array.isArray(rightData?.[field.fieldKey])
        ? (rightData?.[field.fieldKey] as ExtractedLineItem[])
        : [];
      const maxLen = Math.max(leftRows.length, rightRows.length);

      for (let idx = 0; idx < maxLen; idx++) {
        const leftRow: JsonObject | null = leftRows[idx] ?? null;
        const rightRow: JsonObject | null = rightRows[idx] ?? null;
        const isDifferent =
          JSON.stringify(leftRow) !== JSON.stringify(rightRow);
        lineItemDiffs.push({
          arrayFieldKey: field.fieldKey,
          rowIndex: idx,
          leftRow,
          rightRow,
          isDifferent,
        });
      }
    } else {
      fieldDiffs.push({
        fieldKey: field.fieldKey,
        label: field.label,
        dataType: field.dataType,
        leftValue: leftVal,
        rightValue: rightVal,
        isDifferent: JSON.stringify(leftVal) !== JSON.stringify(rightVal),
      });
    }
  }

  return { fieldDiffs, lineItemDiffs };
}
