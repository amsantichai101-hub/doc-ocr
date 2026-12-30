/*
================================================================================
Migration: 002_seed_dev.sql
Target:    SQL Server 2022 (Local Dev / QA Environment)
Purpose:   Idempotent seed for:
             1) Default Workspace ('default-workspace')
             2) WorkspaceProviderConfigs (Local CPU default + Mock Foundry config)
             3) Sample Document Type #1: "นามบัตร" (Business Card, OCR mode)
             4) Sample Document Type #2: "ใบเสร็จ" (Receipt with line_items, OCR mode)
             5) Initial AuditEvents seed entries (guarded by SchemaMigrations)
Policy:    Idempotent (safe to run repeatedly without duplicate rows).
           Zero secrets stored in DB (uses secret_ref only).
================================================================================
*/

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO

IF DB_NAME() IN (N'master', N'tempdb', N'model', N'msdb')
BEGIN
    THROW 50000, N'Refusing to run 002_seed_dev.sql against a SQL Server system database.', 1;
END
GO

BEGIN TRANSACTION;

DECLARE @WorkspaceId      UNIQUEIDENTIFIER = '11111111-1111-1111-1111-111111111111';
DECLARE @DocTypeCardId    UNIQUEIDENTIFIER = '22222222-2222-2222-2222-222222222201';
DECLARE @DocTypeCardVerId UNIQUEIDENTIFIER = '33333333-3333-3333-3333-333333333301';
DECLARE @DestCardId       UNIQUEIDENTIFIER = '44444444-4444-4444-4444-444444444401';

DECLARE @DocTypeRcptId    UNIQUEIDENTIFIER = '22222222-2222-2222-2222-222222222202';
DECLARE @DocTypeRcptVerId UNIQUEIDENTIFIER = '33333333-3333-3333-3333-333333333302';
DECLARE @DestRcptId       UNIQUEIDENTIFIER = '44444444-4444-4444-4444-444444444402';

DECLARE @SeedActor        NVARCHAR(128)    = N'seed-admin';

-- ----------------------------------------------------------------------------
-- 1. Default Workspace
-- ----------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.Workspaces WHERE workspace_id = @WorkspaceId OR slug = N'default-workspace')
BEGIN
    INSERT INTO dbo.Workspaces (workspace_id, slug, name, is_active)
    VALUES (@WorkspaceId, N'default-workspace', N'Default Workspace', 1);
END
ELSE
BEGIN
    SELECT @WorkspaceId = workspace_id
    FROM dbo.Workspaces
    WHERE slug = N'default-workspace';
END

-- ----------------------------------------------------------------------------
-- 2. Workspace Provider Config (Local CPU default + Mock Foundry non-secret settings)
-- ----------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.WorkspaceProviderConfigs WHERE workspace_id = @WorkspaceId)
BEGIN
    DECLARE @ProviderSettingsJson NVARCHAR(MAX) = N'{
  "localCpu": {
    "ocrBaseUrl": "http://127.0.0.1:8001",
    "llmBaseUrl": "http://127.0.0.1:8080/v1",
    "numCtx": 4096,
    "maxTokens": 768,
    "temperature": 0,
    "threads": 4,
    "maxPages": 5,
    "idleUnloadSeconds": 60,
    "ocrTimeoutSecondsPerPage": 30,
    "llmTimeoutSecondsPerPage": 180
  },
  "mockFoundry": {
    "mockLatencyMs": 1500,
    "mockScenario": "SUCCESS",
    "ocrModel": "mock-foundry-ocr-v1",
    "visionModel": "mock-foundry-vision-v1",
    "maxPages": 50
  },
  "azureAiFoundry": {
    "endpoint": "",
    "apiVersion": "2024-10-21",
    "ocrDeployment": "",
    "visionDeployment": ""
  }
}';

    INSERT INTO dbo.WorkspaceProviderConfigs (
        workspace_id,
        active_provider,
        ocr_model,
        llm_model,
        vision_model,
        provider_settings_json,
        secret_ref,
        updated_by_actor
    )
    VALUES (
        @WorkspaceId,
        'LOCAL_CPU',
        N'openthaiocr-2.2.1',
        N'qwen2.5-3b-instruct-q4_k_m',
        N'mock-foundry-vision-v1',
        @ProviderSettingsJson,
        N'FOUNDRY_API_KEY_DEFAULT',
        @SeedActor
    );
END

-- ----------------------------------------------------------------------------
-- 3. Document Type #1: นามบัตร (Business Card)
-- ----------------------------------------------------------------------------
DECLARE @CardSchemaJson NVARCHAR(MAX) = N'{
  "schemaVersion": 1,
  "fields": [
    { "fieldKey": "full_name",    "label": "ชื่อ-นามสกุล",  "dataType": "string", "required": true,  "description": "ชื่อเต็มเจ้าของนามบัตร" },
    { "fieldKey": "job_title",    "label": "ตำแหน่ง",        "dataType": "string", "required": false, "description": "ตำแหน่งงาน" },
    { "fieldKey": "company_name", "label": "บริษัท/องค์กร",  "dataType": "string", "required": true,  "description": "ชื่อบริษัทหรือหน่วยงาน" },
    { "fieldKey": "phone",        "label": "เบอร์โทรศัพท์",  "dataType": "string", "required": false, "description": "หมายเลขโทรศัพท์หลัก" },
    { "fieldKey": "email",        "label": "อีเมล",          "dataType": "string", "required": false, "description": "อีเมลติดต่อ" },
    { "fieldKey": "address",      "label": "ที่อยู่",        "dataType": "string", "required": false, "description": "ที่อยู่สำนักงาน" },
    { "fieldKey": "website",      "label": "เว็บไซต์",       "dataType": "string", "required": false, "description": "URL เว็บไซต์บริษัท" }
  ]
}';

DECLARE @CardSchemaHash CHAR(64) = LOWER(CONVERT(CHAR(64), HASHBYTES('SHA2_256', CAST(@CardSchemaJson AS VARBINARY(MAX))), 2));

IF NOT EXISTS (SELECT 1 FROM dbo.DocumentTypes WHERE workspace_id = @WorkspaceId AND name = N'นามบัตร')
BEGIN
    INSERT INTO dbo.DocumentTypes (
        document_type_id, workspace_id, name, description,
        default_processing_mode, status, current_version_id, created_by_actor
    )
    VALUES (
        @DocTypeCardId, @WorkspaceId, N'นามบัตร',
        N'เอกสารนามบัตรสำหรับสกัดข้อมูลผู้ติดต่อและบริษัท',
        'OCR', 'ACTIVE', NULL, @SeedActor
    );

    INSERT INTO dbo.DocumentTypeVersions (
        document_type_version_id, document_type_id, version_number,
        schema_json, schema_hash, created_by_actor
    )
    VALUES (
        @DocTypeCardVerId, @DocTypeCardId, 1,
        @CardSchemaJson, @CardSchemaHash, @SeedActor
    );

    UPDATE dbo.DocumentTypes
    SET current_version_id = @DocTypeCardVerId
    WHERE document_type_id = @DocTypeCardId;

    INSERT INTO dbo.OutputDestinationConfigs (
        destination_config_id, document_type_id, document_type_version_id,
        enable_dynamic_json_db, enable_excel_export, excel_template_id, excel_mapping_json,
        updated_by_actor
    )
    VALUES (
        @DestCardId, @DocTypeCardId, @DocTypeCardVerId,
        1, 0, NULL, NULL,
        @SeedActor
    );
END

-- ----------------------------------------------------------------------------
-- 4. Document Type #2: ใบเสร็จ (Receipt with line_items)
-- ----------------------------------------------------------------------------
DECLARE @ReceiptSchemaJson NVARCHAR(MAX) = N'{
  "schemaVersion": 1,
  "fields": [
    { "fieldKey": "receipt_no",      "label": "เลขที่ใบเสร็จ",    "dataType": "string",  "required": true,  "description": "รหัสหรือเลขที่ใบเสร็จรับเงิน" },
    { "fieldKey": "issue_date",      "label": "วันที่ออกเอกสาร",  "dataType": "date",    "required": true,  "formatHint": "YYYY-MM-DD" },
    { "fieldKey": "vendor_name",     "label": "ชื่อร้านค้า/บริษัท","dataType": "string",  "required": true,  "description": "ผู้ขายหรือผู้ออกใบเสร็จ" },
    { "fieldKey": "tax_id",          "label": "เลขผู้เสียภาษี",   "dataType": "string",  "required": false, "description": "เลขประจำตัวผู้เสียภาษี 13 หลัก" },
    { "fieldKey": "subtotal",        "label": "ยอดก่อนภาษี",      "dataType": "number",  "required": false },
    { "fieldKey": "vat_amount",      "label": "ภาษีมูลค่าเพิ่ม",   "dataType": "number",  "required": false },
    { "fieldKey": "grand_total",     "label": "ยอดรวมสุทธิ",      "dataType": "number",  "required": true  },
    { "fieldKey": "is_vat_included", "label": "รวม VAT แล้ว",     "dataType": "boolean", "required": false },
    {
      "fieldKey": "line_items",
      "label": "รายการสินค้า/บริการ",
      "dataType": "line_items",
      "required": false,
      "itemFields": [
        { "fieldKey": "description", "label": "รายละเอียด",    "dataType": "string", "required": true },
        { "fieldKey": "quantity",    "label": "จำนวน",         "dataType": "number", "required": true },
        { "fieldKey": "unit_price",  "label": "ราคาต่อหน่วย",   "dataType": "number", "required": true },
        { "fieldKey": "amount",      "label": "จำนวนเงิน",     "dataType": "number", "required": true }
      ]
    }
  ]
}';

DECLARE @ReceiptSchemaHash CHAR(64) = LOWER(CONVERT(CHAR(64), HASHBYTES('SHA2_256', CAST(@ReceiptSchemaJson AS VARBINARY(MAX))), 2));

IF NOT EXISTS (SELECT 1 FROM dbo.DocumentTypes WHERE workspace_id = @WorkspaceId AND name = N'ใบเสร็จ')
BEGIN
    INSERT INTO dbo.DocumentTypes (
        document_type_id, workspace_id, name, description,
        default_processing_mode, status, current_version_id, created_by_actor
    )
    VALUES (
        @DocTypeRcptId, @WorkspaceId, N'ใบเสร็จ',
        N'ใบเสร็จรับเงิน / ใบกำกับภาษีอย่างย่อ พร้อมรายการสินค้า (line_items)',
        'OCR', 'ACTIVE', NULL, @SeedActor
    );

    INSERT INTO dbo.DocumentTypeVersions (
        document_type_version_id, document_type_id, version_number,
        schema_json, schema_hash, created_by_actor
    )
    VALUES (
        @DocTypeRcptVerId, @DocTypeRcptId, 1,
        @ReceiptSchemaJson, @ReceiptSchemaHash, @SeedActor
    );

    UPDATE dbo.DocumentTypes
    SET current_version_id = @DocTypeRcptVerId
    WHERE document_type_id = @DocTypeRcptId;

    INSERT INTO dbo.OutputDestinationConfigs (
        destination_config_id, document_type_id, document_type_version_id,
        enable_dynamic_json_db, enable_excel_export, excel_template_id, excel_mapping_json,
        updated_by_actor
    )
    VALUES (
        @DestRcptId, @DocTypeRcptId, @DocTypeRcptVerId,
        1, 0, NULL, NULL,
        @SeedActor
    );
END

-- ----------------------------------------------------------------------------
-- 5. Initial Audit Events & Seed Tracking (only once)
-- ----------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.SchemaMigrations WHERE migration_id = '002_seed_dev')
BEGIN
    INSERT INTO dbo.AuditEvents (
        workspace_id, document_id, entity_type, entity_id, event_type,
        actor_id, actor_role, correlation_id, payload_json
    )
    VALUES
        (
            @WorkspaceId, NULL, 'DocumentType', CAST(@DocTypeCardId AS NVARCHAR(128)),
            'document_type_created', @SeedActor, 'SYSTEM', NULL,
            N'{"name":"นามบัตร","versionNumber":1,"source":"002_seed_dev"}'
        ),
        (
            @WorkspaceId, NULL, 'DocumentType', CAST(@DocTypeRcptId AS NVARCHAR(128)),
            'document_type_created', @SeedActor, 'SYSTEM', NULL,
            N'{"name":"ใบเสร็จ","versionNumber":1,"source":"002_seed_dev"}'
        );

    INSERT INTO dbo.SchemaMigrations (migration_id, description)
    VALUES ('002_seed_dev', N'Dev seed: default-workspace, Local CPU + Mock Foundry config, นามบัตร & ใบเสร็จ');
END

COMMIT TRANSACTION;
GO
