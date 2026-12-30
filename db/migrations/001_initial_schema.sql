/*
================================================================================
Migration: 001_initial_schema.sql
Target:    SQL Server 2022 (Docker, max server memory = 1536 MB, RAM 16 GB host)
Scope:     14 domain entities + SchemaMigrations, composite FKs, CHECK/ISJSON
           constraints, Filtered Unique Indexes, Append-only AuditEvents,
           LOB out-of-row optimization, RCSI, least-privilege app role.
Policy:    Idempotent (safe to re-run). Forward-only in prod; rollback script
           001_rollback.sql is for dev/reset only.
Note:      Run with sqlcmd -I (or any SqlClient connection) so QUOTED_IDENTIFIER
           and ANSI_NULLS are ON (mandatory for Filtered Indexes & PERSISTED).
================================================================================
*/

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
GO

-- Safety guard: refuse to deploy application schema into SQL Server system databases
IF DB_NAME() IN (N'master', N'tempdb', N'model', N'msdb')
BEGIN
    THROW 50000, N'Refusing to run 001_initial_schema.sql against a SQL Server system database. Switch to your application database first (USE [DocOcr];).', 1;
END
GO

-- ----------------------------------------------------------------------------
-- 0. Database-level & Server-level Guardrails (outside user transaction)
-- ----------------------------------------------------------------------------

-- Enforce 1,536 MB SQL Server memory cap when executed by sysadmin on Docker init
IF IS_SRVROLEMEMBER('sysadmin') = 1
BEGIN
    DECLARE @currentMaxMem INT;
    SELECT @currentMaxMem = CAST(value_in_use AS INT)
    FROM sys.configurations
    WHERE name = N'max server memory (MB)';

    IF @currentMaxMem IS NULL OR @currentMaxMem > 1536
    BEGIN
        EXEC sys.sp_configure N'show advanced options', 1;
        RECONFIGURE;
        EXEC sys.sp_configure N'max server memory (MB)', 1536;
        RECONFIGURE;
    END
END
GO

-- Enable Read Committed Snapshot Isolation (RCSI) so dashboard/SSE readers
-- do not block or get blocked by queue/approval writers.
-- Explicit UPDLOCK, READPAST, ROWLOCK still applies on queue claim queries.
IF EXISTS (
    SELECT 1
    FROM sys.databases
    WHERE name = DB_NAME()
      AND is_read_committed_snapshot_on = 0
)
BEGIN
    DECLARE @dbName SYSNAME = DB_NAME();
    DECLARE @sql NVARCHAR(MAX) =
        N'ALTER DATABASE ' + QUOTENAME(@dbName) + N' SET READ_COMMITTED_SNAPSHOT ON WITH NO_WAIT;';
    EXEC sys.sp_executesql @sql;
END
GO

-- ----------------------------------------------------------------------------
-- 1. Migration Tracking Table
-- ----------------------------------------------------------------------------

IF OBJECT_ID(N'dbo.SchemaMigrations', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SchemaMigrations (
        migration_id VARCHAR(64)  NOT NULL,
        applied_at   DATETIME2(3) NOT NULL CONSTRAINT DF_SchemaMigrations_AppliedAt DEFAULT SYSUTCDATETIME(),
        description  NVARCHAR(256) NULL,
        CONSTRAINT PK_SchemaMigrations PRIMARY KEY CLUSTERED (migration_id)
    );
END
GO

-- ----------------------------------------------------------------------------
-- 2. Core Workspace & Provider Configuration Tables
-- ----------------------------------------------------------------------------

-- 2.1 Workspaces
IF OBJECT_ID(N'dbo.Workspaces', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Workspaces (
        workspace_id UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Workspaces_Id DEFAULT NEWSEQUENTIALID(),
        slug         NVARCHAR(100)    NOT NULL,
        name         NVARCHAR(200)    NOT NULL,
        is_active    BIT              NOT NULL CONSTRAINT DF_Workspaces_IsActive DEFAULT (1),
        created_at   DATETIME2(3)     NOT NULL CONSTRAINT DF_Workspaces_CreatedAt DEFAULT SYSUTCDATETIME(),
        updated_at   DATETIME2(3)     NOT NULL CONSTRAINT DF_Workspaces_UpdatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_Workspaces PRIMARY KEY CLUSTERED (workspace_id),
        CONSTRAINT UQ_Workspaces_Slug UNIQUE NONCLUSTERED (slug),
        CONSTRAINT CK_Workspaces_Slug_NotEmpty CHECK (LEN(LTRIM(RTRIM(slug))) > 0),
        CONSTRAINT CK_Workspaces_Name_NotEmpty CHECK (LEN(LTRIM(RTRIM(name))) > 0)
    );
END
GO

-- 2.2 WorkspaceProviderConfigs (1:1 with Workspaces, non-secret settings only)
IF OBJECT_ID(N'dbo.WorkspaceProviderConfigs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.WorkspaceProviderConfigs (
        workspace_id           UNIQUEIDENTIFIER NOT NULL,
        active_provider        VARCHAR(32)      NOT NULL,
        ocr_model              NVARCHAR(128)    NULL,
        llm_model              NVARCHAR(128)    NULL,
        vision_model           NVARCHAR(128)    NULL,
        provider_settings_json NVARCHAR(MAX)    NULL,
        secret_ref             NVARCHAR(256)    NULL,
        updated_by_actor       NVARCHAR(128)    NOT NULL CONSTRAINT DF_WorkspaceProviderConfigs_Actor DEFAULT (N'system'),
        updated_at             DATETIME2(3)     NOT NULL CONSTRAINT DF_WorkspaceProviderConfigs_UpdatedAt DEFAULT SYSUTCDATETIME(),
        row_version            ROWVERSION       NOT NULL,
        CONSTRAINT PK_WorkspaceProviderConfigs PRIMARY KEY CLUSTERED (workspace_id),
        CONSTRAINT FK_WorkspaceProviderConfigs_Workspaces
            FOREIGN KEY (workspace_id) REFERENCES dbo.Workspaces (workspace_id) ON DELETE NO ACTION,
        CONSTRAINT CK_WorkspaceProviderConfigs_Provider
            CHECK (active_provider IN ('LOCAL_CPU', 'MOCK_FOUNDRY', 'AZURE_AI_FOUNDRY')),
        CONSTRAINT CK_WorkspaceProviderConfigs_SettingsJson
            CHECK (
                provider_settings_json IS NULL
                OR (
                    ISJSON(provider_settings_json) = 1
                    AND provider_settings_json NOT LIKE N'%"apiKey"%'
                    AND provider_settings_json NOT LIKE N'%"api_key"%'
                    AND provider_settings_json NOT LIKE N'%"clientSecret"%'
                )
            )
    );
END
GO

-- ----------------------------------------------------------------------------
-- 3. Document Types, Immutable Schema Versions, Excel Templates & Destinations
-- ----------------------------------------------------------------------------

-- 3.1 DocumentTypes (circular FK current_version_id added after DocumentTypeVersions)
IF OBJECT_ID(N'dbo.DocumentTypes', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DocumentTypes (
        document_type_id        UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DocumentTypes_Id DEFAULT NEWSEQUENTIALID(),
        workspace_id            UNIQUEIDENTIFIER NOT NULL,
        name                    NVARCHAR(200)    NOT NULL,
        description             NVARCHAR(1000)   NULL,
        default_processing_mode VARCHAR(16)      NOT NULL,
        status                  VARCHAR(16)      NOT NULL CONSTRAINT DF_DocumentTypes_Status DEFAULT ('ACTIVE'),
        current_version_id      UNIQUEIDENTIFIER NULL,
        created_by_actor        NVARCHAR(128)    NOT NULL,
        created_at              DATETIME2(3)     NOT NULL CONSTRAINT DF_DocumentTypes_CreatedAt DEFAULT SYSUTCDATETIME(),
        updated_at              DATETIME2(3)     NOT NULL CONSTRAINT DF_DocumentTypes_UpdatedAt DEFAULT SYSUTCDATETIME(),
        row_version             ROWVERSION       NOT NULL,
        CONSTRAINT PK_DocumentTypes PRIMARY KEY CLUSTERED (document_type_id),
        CONSTRAINT FK_DocumentTypes_Workspaces
            FOREIGN KEY (workspace_id) REFERENCES dbo.Workspaces (workspace_id) ON DELETE NO ACTION,
        -- BR-01: Unique DocumentType name per Workspace
        CONSTRAINT UQ_DocumentTypes_Workspace_Name UNIQUE NONCLUSTERED (workspace_id, name),
        -- Composite key for cross-workspace FK scoping
        CONSTRAINT UQ_DocumentTypes_Workspace_Id UNIQUE NONCLUSTERED (workspace_id, document_type_id),
        CONSTRAINT CK_DocumentTypes_Name_NotEmpty CHECK (LEN(LTRIM(RTRIM(name))) > 0),
        CONSTRAINT CK_DocumentTypes_DefaultMode CHECK (default_processing_mode IN ('OCR', 'VISION')),
        CONSTRAINT CK_DocumentTypes_Status CHECK (status IN ('ACTIVE', 'ARCHIVED'))
    );
END
GO

-- 3.2 DocumentTypeVersions (Immutable per version_number; BR-04)
IF OBJECT_ID(N'dbo.DocumentTypeVersions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DocumentTypeVersions (
        document_type_version_id UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DocumentTypeVersions_Id DEFAULT NEWSEQUENTIALID(),
        document_type_id         UNIQUEIDENTIFIER NOT NULL,
        version_number           INT              NOT NULL,
        schema_json              NVARCHAR(MAX)    NOT NULL,
        schema_hash              CHAR(64)         NOT NULL,
        created_by_actor         NVARCHAR(128)    NOT NULL,
        created_at               DATETIME2(3)     NOT NULL CONSTRAINT DF_DocumentTypeVersions_CreatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_DocumentTypeVersions PRIMARY KEY CLUSTERED (document_type_version_id),
        CONSTRAINT FK_DocumentTypeVersions_DocumentTypes
            FOREIGN KEY (document_type_id) REFERENCES dbo.DocumentTypes (document_type_id) ON DELETE NO ACTION,
        CONSTRAINT UQ_DocumentTypeVersions_Type_Version UNIQUE NONCLUSTERED (document_type_id, version_number),
        CONSTRAINT UQ_DocumentTypeVersions_Type_VersionId UNIQUE NONCLUSTERED (document_type_id, document_type_version_id),
        CONSTRAINT CK_DocumentTypeVersions_VersionPos CHECK (version_number >= 1),
        CONSTRAINT CK_DocumentTypeVersions_SchemaJson CHECK (ISJSON(schema_json) = 1),
        CONSTRAINT CK_DocumentTypeVersions_SchemaHash CHECK (LEN(schema_hash) = 64)
    );
END
GO

-- Circular back-pointer FK: DocumentTypes.current_version_id -> DocumentTypeVersions
IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_DocumentTypes_CurrentVersion'
)
BEGIN
    ALTER TABLE dbo.DocumentTypes
        ADD CONSTRAINT FK_DocumentTypes_CurrentVersion
        FOREIGN KEY (document_type_id, current_version_id)
        REFERENCES dbo.DocumentTypeVersions (document_type_id, document_type_version_id)
        ON DELETE NO ACTION;
END
GO

-- 3.3 ExcelTemplates (Immutable per version; file stored on local filesystem <= 10 MB)
IF OBJECT_ID(N'dbo.ExcelTemplates', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ExcelTemplates (
        excel_template_id    UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ExcelTemplates_Id DEFAULT NEWSEQUENTIALID(),
        workspace_id         UNIQUEIDENTIFIER NOT NULL,
        document_type_id     UNIQUEIDENTIFIER NOT NULL,
        version_number       INT              NOT NULL,
        file_name            NVARCHAR(260)    NOT NULL,
        storage_path         NVARCHAR(512)    NOT NULL,
        file_size_bytes      BIGINT           NOT NULL,
        sha256               CHAR(64)         NOT NULL,
        sheets_metadata_json NVARCHAR(MAX)    NOT NULL,
        uploaded_by_actor    NVARCHAR(128)    NOT NULL,
        uploaded_at          DATETIME2(3)     NOT NULL CONSTRAINT DF_ExcelTemplates_UploadedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_ExcelTemplates PRIMARY KEY CLUSTERED (excel_template_id),
        CONSTRAINT FK_ExcelTemplates_DocumentTypes
            FOREIGN KEY (workspace_id, document_type_id)
            REFERENCES dbo.DocumentTypes (workspace_id, document_type_id) ON DELETE NO ACTION,
        CONSTRAINT UQ_ExcelTemplates_Type_Version UNIQUE NONCLUSTERED (document_type_id, version_number),
        CONSTRAINT UQ_ExcelTemplates_Type_TemplateId UNIQUE NONCLUSTERED (document_type_id, excel_template_id),
        CONSTRAINT CK_ExcelTemplates_VersionPos CHECK (version_number >= 1),
        -- BR-07: <= 10 MB (10,485,760 bytes)
        CONSTRAINT CK_ExcelTemplates_FileSize CHECK (file_size_bytes BETWEEN 1 AND 10485760),
        CONSTRAINT CK_ExcelTemplates_Sha256 CHECK (LEN(sha256) = 64),
        CONSTRAINT CK_ExcelTemplates_SheetsMetaJson CHECK (ISJSON(sheets_metadata_json) = 1)
    );
END
GO

-- 3.4 OutputDestinationConfigs (1:1 per DocumentTypeVersion; BR-05 & BR-07)
IF OBJECT_ID(N'dbo.OutputDestinationConfigs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.OutputDestinationConfigs (
        destination_config_id    UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_OutputDestinationConfigs_Id DEFAULT NEWSEQUENTIALID(),
        document_type_id         UNIQUEIDENTIFIER NOT NULL,
        document_type_version_id UNIQUEIDENTIFIER NOT NULL,
        enable_dynamic_json_db   BIT              NOT NULL CONSTRAINT DF_OutputDestinationConfigs_EnableJson DEFAULT (1),
        enable_excel_export      BIT              NOT NULL CONSTRAINT DF_OutputDestinationConfigs_EnableExcel DEFAULT (0),
        excel_template_id        UNIQUEIDENTIFIER NULL,
        excel_mapping_json       NVARCHAR(MAX)    NULL,
        updated_by_actor         NVARCHAR(128)    NOT NULL,
        updated_at               DATETIME2(3)     NOT NULL CONSTRAINT DF_OutputDestinationConfigs_UpdatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_OutputDestinationConfigs PRIMARY KEY CLUSTERED (destination_config_id),
        CONSTRAINT UQ_OutputDestinationConfigs_Version UNIQUE NONCLUSTERED (document_type_version_id),
        CONSTRAINT FK_OutputDestinationConfigs_Version
            FOREIGN KEY (document_type_id, document_type_version_id)
            REFERENCES dbo.DocumentTypeVersions (document_type_id, document_type_version_id) ON DELETE NO ACTION,
        -- Prevents binding an ExcelTemplate from a different DocumentType
        CONSTRAINT FK_OutputDestinationConfigs_Template
            FOREIGN KEY (document_type_id, excel_template_id)
            REFERENCES dbo.ExcelTemplates (document_type_id, excel_template_id) ON DELETE NO ACTION,
        -- BR-05: At least one output destination must be enabled
        CONSTRAINT CK_OutputDestinationConfigs_AtLeastOne
            CHECK (enable_dynamic_json_db = 1 OR enable_excel_export = 1),
        -- BR-07: Excel export requires a bound template
        CONSTRAINT CK_OutputDestinationConfigs_ExcelRequiresTemplate
            CHECK (enable_excel_export = 0 OR excel_template_id IS NOT NULL),
        CONSTRAINT CK_OutputDestinationConfigs_MappingJson
            CHECK (excel_mapping_json IS NULL OR ISJSON(excel_mapping_json) = 1)
    );
END
GO

-- ----------------------------------------------------------------------------
-- 4. Documents, Queue, Extraction Runs, Revisions, Dynamic JSON & Exports
--    Append-heavy tables use BIGINT IDENTITY clustered keys to prevent UUID
--    page splits and cut nonclustered index leaf footprint under 1536 MB cap.
-- ----------------------------------------------------------------------------

-- 4.1 Documents
IF OBJECT_ID(N'dbo.Documents', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Documents (
        row_seq                     BIGINT           IDENTITY(1,1) NOT NULL,
        document_id                 UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Documents_Id DEFAULT NEWSEQUENTIALID(),
        workspace_id                UNIQUEIDENTIFIER NOT NULL,
        document_type_id            UNIQUEIDENTIFIER NOT NULL,
        document_type_version_id    UNIQUEIDENTIFIER NOT NULL,
        original_file_name          NVARCHAR(260)    NOT NULL,
        content_type                VARCHAR(100)     NOT NULL,
        file_size_bytes             BIGINT           NOT NULL,
        sha256                      CHAR(64)         NOT NULL,
        page_count                  INT              NOT NULL,
        storage_path                NVARCHAR(512)    NOT NULL,
        review_status               VARCHAR(32)      NOT NULL CONSTRAINT DF_Documents_ReviewStatus DEFAULT ('PENDING_EXTRACTION'),
        current_revision_id         UNIQUEIDENTIFIER NULL,
        latest_approved_revision_id UNIQUEIDENTIFIER NULL,
        required_approved_kind      AS (ISNULL(CAST('APPROVED' AS VARCHAR(20)), 'APPROVED')) PERSISTED,
        row_version                 ROWVERSION       NOT NULL,
        created_by_actor            NVARCHAR(128)    NOT NULL,
        created_at                  DATETIME2(3)     NOT NULL CONSTRAINT DF_Documents_CreatedAt DEFAULT SYSUTCDATETIME(),
        updated_at                  DATETIME2(3)     NOT NULL CONSTRAINT DF_Documents_UpdatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_Documents_RowSeq UNIQUE CLUSTERED (row_seq),
        CONSTRAINT PK_Documents PRIMARY KEY NONCLUSTERED (document_id),
        CONSTRAINT UQ_Documents_Workspace_Id UNIQUE NONCLUSTERED (workspace_id, document_id),
        CONSTRAINT FK_Documents_DocumentTypes
            FOREIGN KEY (workspace_id, document_type_id)
            REFERENCES dbo.DocumentTypes (workspace_id, document_type_id) ON DELETE NO ACTION,
        CONSTRAINT FK_Documents_DocumentTypeVersions
            FOREIGN KEY (document_type_id, document_type_version_id)
            REFERENCES dbo.DocumentTypeVersions (document_type_id, document_type_version_id) ON DELETE NO ACTION,
        CONSTRAINT CK_Documents_ContentType
            CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
        -- BR-11: <= 20 MB (20,971,520 bytes)
        CONSTRAINT CK_Documents_FileSize
            CHECK (file_size_bytes BETWEEN 1 AND 20971520),
        CONSTRAINT CK_Documents_Sha256 CHECK (LEN(sha256) = 64),
        CONSTRAINT CK_Documents_PageCount CHECK (page_count >= 1),
        CONSTRAINT CK_Documents_ReviewStatus
            CHECK (review_status IN ('PENDING_EXTRACTION', 'NEEDS_REVIEW', 'APPROVED')),
        CONSTRAINT CK_Documents_ApprovedRequiresRevision
            CHECK (review_status <> 'APPROVED' OR latest_approved_revision_id IS NOT NULL)
    );
END
GO

-- 4.2 ProcessingQueueItems (Dual-Lane Transactional Queue; FIFO via queue_seq)
IF OBJECT_ID(N'dbo.ProcessingQueueItems', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ProcessingQueueItems (
        queue_seq           BIGINT           IDENTITY(1,1) NOT NULL,
        job_id              UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ProcessingQueueItems_Id DEFAULT NEWSEQUENTIALID(),
        workspace_id        UNIQUEIDENTIFIER NOT NULL,
        document_id         UNIQUEIDENTIFIER NOT NULL,
        queue_lane          VARCHAR(16)      NOT NULL,
        provider_type       VARCHAR(32)      NOT NULL,
        processing_mode     VARCHAR(16)      NOT NULL,
        model_snapshot_json NVARCHAR(MAX)    NOT NULL,
        status              VARCHAR(16)      NOT NULL CONSTRAINT DF_ProcessingQueueItems_Status DEFAULT ('QUEUED'),
        cancel_requested    BIT              NOT NULL CONSTRAINT DF_ProcessingQueueItems_CancelReq DEFAULT (0),
        progress_stage      VARCHAR(32)      NULL,
        current_page        INT              NOT NULL CONSTRAINT DF_ProcessingQueueItems_CurPage DEFAULT (0),
        total_pages         INT              NOT NULL CONSTRAINT DF_ProcessingQueueItems_TotPages DEFAULT (1),
        lease_owner         NVARCHAR(128)    NULL,
        lease_expires_at    DATETIME2(3)     NULL,
        error_code          VARCHAR(64)      NULL,
        error_message       NVARCHAR(2000)   NULL,
        attempt_number      INT              NOT NULL CONSTRAINT DF_ProcessingQueueItems_Attempt DEFAULT (1),
        parent_job_id       UNIQUEIDENTIFIER NULL,
        idempotency_key     NVARCHAR(128)    NULL,
        requested_by_actor  NVARCHAR(128)    NOT NULL,
        requested_by_role   VARCHAR(32)      NOT NULL,
        enqueued_at         DATETIME2(3)     NOT NULL CONSTRAINT DF_ProcessingQueueItems_EnqueuedAt DEFAULT SYSUTCDATETIME(),
        started_at          DATETIME2(3)     NULL,
        completed_at        DATETIME2(3)     NULL,
        CONSTRAINT UQ_ProcessingQueueItems_QueueSeq UNIQUE CLUSTERED (queue_seq),
        CONSTRAINT PK_ProcessingQueueItems PRIMARY KEY NONCLUSTERED (job_id),
        CONSTRAINT FK_ProcessingQueueItems_Documents
            FOREIGN KEY (workspace_id, document_id)
            REFERENCES dbo.Documents (workspace_id, document_id) ON DELETE NO ACTION,
        CONSTRAINT FK_ProcessingQueueItems_ParentJob
            FOREIGN KEY (parent_job_id)
            REFERENCES dbo.ProcessingQueueItems (job_id) ON DELETE NO ACTION,
        CONSTRAINT CK_ProcessingQueueItems_Lane CHECK (queue_lane IN ('LOCAL_CPU', 'FOUNDRY')),
        CONSTRAINT CK_ProcessingQueueItems_Provider CHECK (provider_type IN ('LOCAL_CPU', 'MOCK_FOUNDRY', 'AZURE_AI_FOUNDRY')),
        CONSTRAINT CK_ProcessingQueueItems_Mode CHECK (processing_mode IN ('OCR', 'VISION')),
        -- BR-09: Local CPU does not support VISION mode
        CONSTRAINT CK_ProcessingQueueItems_CapabilityGuard
            CHECK (NOT (provider_type = 'LOCAL_CPU' AND processing_mode = 'VISION')),
        -- BR-12 / BR-13: Strict lane routing per provider
        CONSTRAINT CK_ProcessingQueueItems_LaneRouting
            CHECK (
                (provider_type = 'LOCAL_CPU' AND queue_lane = 'LOCAL_CPU')
                OR (provider_type IN ('MOCK_FOUNDRY', 'AZURE_AI_FOUNDRY') AND queue_lane = 'FOUNDRY')
            ),
        -- BR-11: Local CPU page cap <= 5 pages in MVP
        CONSTRAINT CK_ProcessingQueueItems_LocalPageCap
            CHECK (provider_type <> 'LOCAL_CPU' OR total_pages <= 5),
        CONSTRAINT CK_ProcessingQueueItems_ModelSnapshotJson CHECK (ISJSON(model_snapshot_json) = 1),
        CONSTRAINT CK_ProcessingQueueItems_Status
            CHECK (status IN ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED')),
        CONSTRAINT CK_ProcessingQueueItems_ProgressStage
            CHECK (
                progress_stage IS NULL
                OR progress_stage IN (
                    'QUEUED', 'OCR_RUNNING', 'LLM_BOOTING', 'LLM_RUNNING',
                    'PARSING', 'VALIDATING', 'COMPLETED', 'FAILED', 'CANCELLED'
                )
            ),
        CONSTRAINT CK_ProcessingQueueItems_Pages CHECK (current_page >= 0 AND total_pages >= 1 AND current_page <= total_pages),
        CONSTRAINT CK_ProcessingQueueItems_Attempt CHECK (attempt_number >= 1),
        CONSTRAINT CK_ProcessingQueueItems_ActorRole CHECK (requested_by_role IN ('WORKSPACE_ADMIN', 'OPERATOR', 'VIEWER')),
        CONSTRAINT CK_ProcessingQueueItems_ProcessingLease
            CHECK (
                status <> 'PROCESSING'
                OR (lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL AND started_at IS NOT NULL)
            )
    );
END
GO

-- 4.3 ExtractionRuns (Immutable run history; BR-15)
IF OBJECT_ID(N'dbo.ExtractionRuns', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ExtractionRuns (
        row_seq                  BIGINT           IDENTITY(1,1) NOT NULL,
        run_id                   UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ExtractionRuns_Id DEFAULT NEWSEQUENTIALID(),
        job_id                   UNIQUEIDENTIFIER NOT NULL,
        workspace_id             UNIQUEIDENTIFIER NOT NULL,
        document_id              UNIQUEIDENTIFIER NOT NULL,
        document_type_version_id UNIQUEIDENTIFIER NOT NULL,
        run_number               INT              NOT NULL,
        provider_type            VARCHAR(32)      NOT NULL,
        processing_mode          VARCHAR(16)      NOT NULL,
        ocr_model                NVARCHAR(128)    NULL,
        llm_or_vision_model      NVARCHAR(128)    NULL,
        run_status               VARCHAR(16)      NOT NULL,
        raw_ocr_text             NVARCHAR(MAX)    NULL,
        raw_model_output         NVARCHAR(MAX)    NULL,
        extracted_data_json      NVARCHAR(MAX)    NULL,
        parse_error_message      NVARCHAR(2000)   NULL,
        validation_issues_json   NVARCHAR(MAX)    NULL,
        ocr_duration_ms          INT              NULL,
        llm_duration_ms          INT              NULL,
        total_duration_ms        INT              NOT NULL,
        prompt_tokens            INT              NULL,
        completion_tokens        INT              NULL,
        created_at               DATETIME2(3)     NOT NULL CONSTRAINT DF_ExtractionRuns_CreatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_ExtractionRuns_RowSeq UNIQUE CLUSTERED (row_seq),
        CONSTRAINT PK_ExtractionRuns PRIMARY KEY NONCLUSTERED (run_id),
        CONSTRAINT UQ_ExtractionRuns_JobId UNIQUE NONCLUSTERED (job_id),
        CONSTRAINT UQ_ExtractionRuns_Document_RunNumber UNIQUE NONCLUSTERED (document_id, run_number),
        CONSTRAINT UQ_ExtractionRuns_Document_RunId UNIQUE NONCLUSTERED (document_id, run_id),
        CONSTRAINT FK_ExtractionRuns_Job
            FOREIGN KEY (job_id) REFERENCES dbo.ProcessingQueueItems (job_id) ON DELETE NO ACTION,
        CONSTRAINT FK_ExtractionRuns_Documents
            FOREIGN KEY (workspace_id, document_id)
            REFERENCES dbo.Documents (workspace_id, document_id) ON DELETE NO ACTION,
        CONSTRAINT FK_ExtractionRuns_DocumentTypeVersions
            FOREIGN KEY (document_type_version_id)
            REFERENCES dbo.DocumentTypeVersions (document_type_version_id) ON DELETE NO ACTION,
        CONSTRAINT CK_ExtractionRuns_RunNumber CHECK (run_number >= 1),
        CONSTRAINT CK_ExtractionRuns_Provider CHECK (provider_type IN ('LOCAL_CPU', 'MOCK_FOUNDRY', 'AZURE_AI_FOUNDRY')),
        CONSTRAINT CK_ExtractionRuns_Mode CHECK (processing_mode IN ('OCR', 'VISION')),
        CONSTRAINT CK_ExtractionRuns_Status CHECK (run_status IN ('EXTRACTED', 'PARSE_ERROR')),
        CONSTRAINT CK_ExtractionRuns_ExtractedJson CHECK (extracted_data_json IS NULL OR ISJSON(extracted_data_json) = 1),
        CONSTRAINT CK_ExtractionRuns_ValidationIssuesJson CHECK (validation_issues_json IS NULL OR ISJSON(validation_issues_json) = 1),
        CONSTRAINT CK_ExtractionRuns_Durations
            CHECK (
                (ocr_duration_ms IS NULL OR ocr_duration_ms >= 0)
                AND (llm_duration_ms IS NULL OR llm_duration_ms >= 0)
                AND total_duration_ms >= 0
            ),
        CONSTRAINT CK_ExtractionRuns_Tokens
            CHECK (
                (prompt_tokens IS NULL OR prompt_tokens >= 0)
                AND (completion_tokens IS NULL OR completion_tokens >= 0)
            )
    );
END
GO

-- 4.4 DocumentRevisions (Draft, Compare-Resolved, Approved; BR-14/BR-15/BR-16)
IF OBJECT_ID(N'dbo.DocumentRevisions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DocumentRevisions (
        row_seq                  BIGINT           IDENTITY(1,1) NOT NULL,
        revision_id              UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DocumentRevisions_Id DEFAULT NEWSEQUENTIALID(),
        workspace_id             UNIQUEIDENTIFIER NOT NULL,
        document_id              UNIQUEIDENTIFIER NOT NULL,
        document_type_version_id UNIQUEIDENTIFIER NOT NULL,
        revision_number          INT              NOT NULL,
        revision_kind            VARCHAR(20)      NOT NULL,
        source_run_id            UNIQUEIDENTIFIER NULL,
        compare_left_run_id      UNIQUEIDENTIFIER NULL,
        compare_right_run_id     UNIQUEIDENTIFIER NULL,
        field_provenance_json    NVARCHAR(MAX)    NULL,
        data_json                NVARCHAR(MAX)    NOT NULL,
        is_valid                 BIT              NOT NULL,
        validation_errors_json   NVARCHAR(MAX)    NULL,
        created_by_actor         NVARCHAR(128)    NOT NULL,
        created_by_role          VARCHAR(32)      NOT NULL,
        created_at               DATETIME2(3)     NOT NULL CONSTRAINT DF_DocumentRevisions_CreatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_DocumentRevisions_RowSeq UNIQUE CLUSTERED (row_seq),
        CONSTRAINT PK_DocumentRevisions PRIMARY KEY NONCLUSTERED (revision_id),
        CONSTRAINT UQ_DocumentRevisions_Document_RevNum UNIQUE NONCLUSTERED (document_id, revision_number),
        CONSTRAINT UQ_DocumentRevisions_Document_RevId UNIQUE NONCLUSTERED (document_id, revision_id),
        -- Composite key enabling DB-enforced APPROVED-only references (BR-06 / BR-07)
        CONSTRAINT UQ_DocumentRevisions_Document_RevId_Kind UNIQUE NONCLUSTERED (document_id, revision_id, revision_kind),
        CONSTRAINT FK_DocumentRevisions_Documents
            FOREIGN KEY (workspace_id, document_id)
            REFERENCES dbo.Documents (workspace_id, document_id) ON DELETE NO ACTION,
        CONSTRAINT FK_DocumentRevisions_DocumentTypeVersions
            FOREIGN KEY (document_type_version_id)
            REFERENCES dbo.DocumentTypeVersions (document_type_version_id) ON DELETE NO ACTION,
        CONSTRAINT FK_DocumentRevisions_SourceRun
            FOREIGN KEY (document_id, source_run_id)
            REFERENCES dbo.ExtractionRuns (document_id, run_id) ON DELETE NO ACTION,
        CONSTRAINT FK_DocumentRevisions_CompareLeftRun
            FOREIGN KEY (document_id, compare_left_run_id)
            REFERENCES dbo.ExtractionRuns (document_id, run_id) ON DELETE NO ACTION,
        CONSTRAINT FK_DocumentRevisions_CompareRightRun
            FOREIGN KEY (document_id, compare_right_run_id)
            REFERENCES dbo.ExtractionRuns (document_id, run_id) ON DELETE NO ACTION,
        CONSTRAINT CK_DocumentRevisions_RevNum CHECK (revision_number >= 1),
        CONSTRAINT CK_DocumentRevisions_Kind CHECK (revision_kind IN ('DRAFT', 'COMPARE_RESOLVED', 'APPROVED')),
        -- BR-16: Cannot create APPROVED revision when validation failed
        CONSTRAINT CK_DocumentRevisions_ApprovedMustBeValid CHECK (revision_kind <> 'APPROVED' OR is_valid = 1),
        CONSTRAINT CK_DocumentRevisions_CompareRuns
            CHECK (
                revision_kind <> 'COMPARE_RESOLVED'
                OR (
                    compare_left_run_id IS NOT NULL
                    AND compare_right_run_id IS NOT NULL
                    AND compare_left_run_id <> compare_right_run_id
                )
            ),
        CONSTRAINT CK_DocumentRevisions_ProvenanceJson CHECK (field_provenance_json IS NULL OR ISJSON(field_provenance_json) = 1),
        CONSTRAINT CK_DocumentRevisions_DataJson CHECK (ISJSON(data_json) = 1),
        CONSTRAINT CK_DocumentRevisions_ValidationErrorsJson CHECK (validation_errors_json IS NULL OR ISJSON(validation_errors_json) = 1),
        CONSTRAINT CK_DocumentRevisions_ActorRole CHECK (created_by_role IN ('WORKSPACE_ADMIN', 'OPERATOR', 'VIEWER'))
    );
END
GO

-- Circular back-pointer FKs on Documents -> DocumentRevisions
IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Documents_CurrentRevision'
)
BEGIN
    ALTER TABLE dbo.Documents
        ADD CONSTRAINT FK_Documents_CurrentRevision
        FOREIGN KEY (document_id, current_revision_id)
        REFERENCES dbo.DocumentRevisions (document_id, revision_id)
        ON DELETE NO ACTION;
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Documents_LatestApprovedRevision'
)
BEGIN
    ALTER TABLE dbo.Documents
        ADD CONSTRAINT FK_Documents_LatestApprovedRevision
        FOREIGN KEY (document_id, latest_approved_revision_id, required_approved_kind)
        REFERENCES dbo.DocumentRevisions (document_id, revision_id, revision_kind)
        ON DELETE NO ACTION;
END
GO

-- 4.5 DynamicJsonRecords (Central Dynamic JSON DB; APPROVED-only enforced via FK)
IF OBJECT_ID(N'dbo.DynamicJsonRecords', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DynamicJsonRecords (
        row_seq                  BIGINT           IDENTITY(1,1) NOT NULL,
        record_id                UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DynamicJsonRecords_Id DEFAULT NEWSEQUENTIALID(),
        workspace_id             UNIQUEIDENTIFIER NOT NULL,
        document_id              UNIQUEIDENTIFIER NOT NULL,
        document_type_id         UNIQUEIDENTIFIER NOT NULL,
        document_type_version_id UNIQUEIDENTIFIER NOT NULL,
        approved_revision_id     UNIQUEIDENTIFIER NOT NULL,
        required_revision_kind   AS (ISNULL(CAST('APPROVED' AS VARCHAR(20)), 'APPROVED')) PERSISTED,
        source_run_id            UNIQUEIDENTIFIER NULL,
        commit_version           INT              NOT NULL CONSTRAINT DF_DynamicJsonRecords_CommitVer DEFAULT (1),
        last_idempotency_key     NVARCHAR(128)    NULL,
        payload_json             NVARCHAR(MAX)    NOT NULL,
        committed_by_actor       NVARCHAR(128)    NOT NULL,
        committed_at             DATETIME2(3)     NOT NULL CONSTRAINT DF_DynamicJsonRecords_CommittedAt DEFAULT SYSUTCDATETIME(),
        updated_at               DATETIME2(3)     NOT NULL CONSTRAINT DF_DynamicJsonRecords_UpdatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_DynamicJsonRecords_RowSeq UNIQUE CLUSTERED (row_seq),
        CONSTRAINT PK_DynamicJsonRecords PRIMARY KEY NONCLUSTERED (record_id),
        CONSTRAINT UQ_DynamicJsonRecords_DocumentId UNIQUE NONCLUSTERED (document_id),
        CONSTRAINT FK_DynamicJsonRecords_Documents
            FOREIGN KEY (workspace_id, document_id)
            REFERENCES dbo.Documents (workspace_id, document_id) ON DELETE NO ACTION,
        CONSTRAINT FK_DynamicJsonRecords_DocumentTypeVersions
            FOREIGN KEY (document_type_id, document_type_version_id)
            REFERENCES dbo.DocumentTypeVersions (document_type_id, document_type_version_id) ON DELETE NO ACTION,
        -- BR-06: Only an APPROVED revision belonging to the same Document may be committed
        CONSTRAINT FK_DynamicJsonRecords_ApprovedRevision
            FOREIGN KEY (document_id, approved_revision_id, required_revision_kind)
            REFERENCES dbo.DocumentRevisions (document_id, revision_id, revision_kind) ON DELETE NO ACTION,
        CONSTRAINT FK_DynamicJsonRecords_SourceRun
            FOREIGN KEY (document_id, source_run_id)
            REFERENCES dbo.ExtractionRuns (document_id, run_id) ON DELETE NO ACTION,
        CONSTRAINT CK_DynamicJsonRecords_CommitVersion CHECK (commit_version >= 1),
        CONSTRAINT CK_DynamicJsonRecords_PayloadJson CHECK (ISJSON(payload_json) = 1)
    );
END
GO

-- 4.6 ExcelExportArtifacts (Immutable export metadata; APPROVED-only enforced via FK)
IF OBJECT_ID(N'dbo.ExcelExportArtifacts', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ExcelExportArtifacts (
        row_seq                  BIGINT           IDENTITY(1,1) NOT NULL,
        export_id                UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ExcelExportArtifacts_Id DEFAULT NEWSEQUENTIALID(),
        workspace_id             UNIQUEIDENTIFIER NOT NULL,
        document_id              UNIQUEIDENTIFIER NOT NULL,
        document_type_version_id UNIQUEIDENTIFIER NOT NULL,
        excel_template_id        UNIQUEIDENTIFIER NOT NULL,
        approved_revision_id     UNIQUEIDENTIFIER NOT NULL,
        required_revision_kind   AS (ISNULL(CAST('APPROVED' AS VARCHAR(20)), 'APPROVED')) PERSISTED,
        revision_number          INT              NOT NULL,
        file_name                NVARCHAR(260)    NOT NULL,
        storage_path             NVARCHAR(512)    NOT NULL,
        file_size_bytes          BIGINT           NOT NULL,
        sha256                   CHAR(64)         NOT NULL,
        created_by_actor         NVARCHAR(128)    NOT NULL,
        created_at               DATETIME2(3)     NOT NULL CONSTRAINT DF_ExcelExportArtifacts_CreatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_ExcelExportArtifacts_RowSeq UNIQUE CLUSTERED (row_seq),
        CONSTRAINT PK_ExcelExportArtifacts PRIMARY KEY NONCLUSTERED (export_id),
        CONSTRAINT FK_ExcelExportArtifacts_Documents
            FOREIGN KEY (workspace_id, document_id)
            REFERENCES dbo.Documents (workspace_id, document_id) ON DELETE NO ACTION,
        CONSTRAINT FK_ExcelExportArtifacts_DocumentTypeVersions
            FOREIGN KEY (document_type_version_id)
            REFERENCES dbo.DocumentTypeVersions (document_type_version_id) ON DELETE NO ACTION,
        CONSTRAINT FK_ExcelExportArtifacts_ExcelTemplates
            FOREIGN KEY (excel_template_id)
            REFERENCES dbo.ExcelTemplates (excel_template_id) ON DELETE NO ACTION,
        -- BR-07 / BR-16: Export must reference an APPROVED revision of the same Document
        CONSTRAINT FK_ExcelExportArtifacts_ApprovedRevision
            FOREIGN KEY (document_id, approved_revision_id, required_revision_kind)
            REFERENCES dbo.DocumentRevisions (document_id, revision_id, revision_kind) ON DELETE NO ACTION,
        CONSTRAINT CK_ExcelExportArtifacts_RevNum CHECK (revision_number >= 1),
        CONSTRAINT CK_ExcelExportArtifacts_FileSize CHECK (file_size_bytes >= 1),
        CONSTRAINT CK_ExcelExportArtifacts_Sha256 CHECK (LEN(sha256) = 64)
    );
END
GO

-- ----------------------------------------------------------------------------
-- 5. Append-Only Audit Trail & Idempotency Store
-- ----------------------------------------------------------------------------

-- 5.1 AuditEvents (Append-only; BR-17)
IF OBJECT_ID(N'dbo.AuditEvents', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.AuditEvents (
        audit_event_id BIGINT           IDENTITY(1,1) NOT NULL,
        workspace_id   UNIQUEIDENTIFIER NOT NULL,
        document_id    UNIQUEIDENTIFIER NULL,
        entity_type    VARCHAR(64)      NOT NULL,
        entity_id      NVARCHAR(128)    NOT NULL,
        event_type     VARCHAR(64)      NOT NULL,
        actor_id       NVARCHAR(128)    NOT NULL,
        actor_role     VARCHAR(32)      NOT NULL,
        correlation_id UNIQUEIDENTIFIER NULL,
        payload_json   NVARCHAR(MAX)    NULL,
        created_at     DATETIME2(3)     NOT NULL CONSTRAINT DF_AuditEvents_CreatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_AuditEvents PRIMARY KEY CLUSTERED (audit_event_id),
        CONSTRAINT FK_AuditEvents_Workspaces
            FOREIGN KEY (workspace_id) REFERENCES dbo.Workspaces (workspace_id) ON DELETE NO ACTION,
        CONSTRAINT FK_AuditEvents_Documents
            FOREIGN KEY (workspace_id, document_id)
            REFERENCES dbo.Documents (workspace_id, document_id) ON DELETE NO ACTION,
        CONSTRAINT CK_AuditEvents_ActorRole
            CHECK (actor_role IN ('WORKSPACE_ADMIN', 'OPERATOR', 'VIEWER', 'SYSTEM')),
        CONSTRAINT CK_AuditEvents_PayloadJson
            CHECK (payload_json IS NULL OR ISJSON(payload_json) = 1)
    );
END
GO

-- 5.2 IdempotencyRecords (24h TTL for mutating commands)
IF OBJECT_ID(N'dbo.IdempotencyRecords', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.IdempotencyRecords (
        workspace_id         UNIQUEIDENTIFIER NOT NULL,
        scope                VARCHAR(64)      NOT NULL,
        idempotency_key      NVARCHAR(128)    NOT NULL,
        request_hash         CHAR(64)         NOT NULL,
        response_status_code SMALLINT         NOT NULL,
        response_body_json   NVARCHAR(MAX)    NOT NULL,
        created_at           DATETIME2(3)     NOT NULL CONSTRAINT DF_IdempotencyRecords_CreatedAt DEFAULT SYSUTCDATETIME(),
        expires_at           DATETIME2(3)     NOT NULL,
        CONSTRAINT PK_IdempotencyRecords PRIMARY KEY CLUSTERED (workspace_id, scope, idempotency_key),
        CONSTRAINT FK_IdempotencyRecords_Workspaces
            FOREIGN KEY (workspace_id) REFERENCES dbo.Workspaces (workspace_id) ON DELETE NO ACTION,
        CONSTRAINT CK_IdempotencyRecords_Scope CHECK (LEN(LTRIM(RTRIM(scope))) > 0),
        CONSTRAINT CK_IdempotencyRecords_Key CHECK (LEN(LTRIM(RTRIM(idempotency_key))) > 0),
        CONSTRAINT CK_IdempotencyRecords_ReqHash CHECK (LEN(request_hash) = 64),
        CONSTRAINT CK_IdempotencyRecords_StatusCode CHECK (response_status_code BETWEEN 100 AND 599),
        CONSTRAINT CK_IdempotencyRecords_ResponseJson CHECK (ISJSON(response_body_json) = 1),
        CONSTRAINT CK_IdempotencyRecords_ExpiresAfterCreated CHECK (expires_at > created_at)
    );
END
GO

-- ----------------------------------------------------------------------------
-- 6. Filtered Unique Indexes & Workload-Specific Secondary Indexes
-- ----------------------------------------------------------------------------

-- [CRITICAL] BR-12: Physical DB guarantee that at most 1 LOCAL_CPU job is PROCESSING
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_ProcessingQueueItems_LocalCpu_SingleActive'
      AND object_id = OBJECT_ID(N'dbo.ProcessingQueueItems')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX UX_ProcessingQueueItems_LocalCpu_SingleActive
        ON dbo.ProcessingQueueItems (queue_lane)
        WHERE queue_lane = 'LOCAL_CPU' AND status = 'PROCESSING';
END
GO

-- Queue-level Idempotency guard per Workspace
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_ProcessingQueueItems_Workspace_Idempotency'
      AND object_id = OBJECT_ID(N'dbo.ProcessingQueueItems')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX UX_ProcessingQueueItems_Workspace_Idempotency
        ON dbo.ProcessingQueueItems (workspace_id, idempotency_key)
        WHERE idempotency_key IS NOT NULL;
END
GO

-- Fast FIFO Claim index for both LOCAL_CPU and FOUNDRY workers (UPDLOCK, READPAST, ROWLOCK)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_ProcessingQueueItems_Claim_Queued'
      AND object_id = OBJECT_ID(N'dbo.ProcessingQueueItems')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_ProcessingQueueItems_Claim_Queued
        ON dbo.ProcessingQueueItems (queue_lane, queue_seq ASC)
        INCLUDE (job_id, workspace_id, document_id, provider_type, processing_mode, attempt_number)
        WHERE status = 'QUEUED';
END
GO

-- Fast Lease Expiry Reaper index for stuck PROCESSING jobs
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_ProcessingQueueItems_LeaseExpiry'
      AND object_id = OBJECT_ID(N'dbo.ProcessingQueueItems')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_ProcessingQueueItems_LeaseExpiry
        ON dbo.ProcessingQueueItems (lease_expires_at ASC, job_id)
        INCLUDE (queue_lane, workspace_id, document_id, lease_owner)
        WHERE status = 'PROCESSING';
END
GO

-- Queue Dashboard & Position Calculation index
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_ProcessingQueueItems_Dashboard'
      AND object_id = OBJECT_ID(N'dbo.ProcessingQueueItems')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_ProcessingQueueItems_Dashboard
        ON dbo.ProcessingQueueItems (workspace_id, queue_lane, status, queue_seq ASC)
        INCLUDE (job_id, document_id, provider_type, processing_mode, progress_stage, current_page, total_pages, enqueued_at, started_at, completed_at);
END
GO

-- Latest job lookup per Document
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_ProcessingQueueItems_Document'
      AND object_id = OBJECT_ID(N'dbo.ProcessingQueueItems')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_ProcessingQueueItems_Document
        ON dbo.ProcessingQueueItems (document_id, queue_seq DESC)
        INCLUDE (job_id, queue_lane, provider_type, processing_mode, status, progress_stage, error_code);
END
GO

-- Document Types list per Workspace
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_DocumentTypes_Workspace_Status'
      AND object_id = OBJECT_ID(N'dbo.DocumentTypes')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_DocumentTypes_Workspace_Status
        ON dbo.DocumentTypes (workspace_id, status, name ASC)
        INCLUDE (document_type_id, default_processing_mode, current_version_id, updated_at);
END
GO

-- Document List (filtered by workspace & review_status, sorted by newest)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_Documents_Workspace_ReviewStatus_CreatedAt'
      AND object_id = OBJECT_ID(N'dbo.Documents')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_Documents_Workspace_ReviewStatus_CreatedAt
        ON dbo.Documents (workspace_id, review_status, created_at DESC)
        INCLUDE (document_id, document_type_id, document_type_version_id, original_file_name, page_count, latest_approved_revision_id);
END
GO

-- Document List (filtered by workspace & document_type_id, sorted by newest)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_Documents_Workspace_DocType_CreatedAt'
      AND object_id = OBJECT_ID(N'dbo.Documents')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_Documents_Workspace_DocType_CreatedAt
        ON dbo.Documents (workspace_id, document_type_id, created_at DESC)
        INCLUDE (document_id, review_status, original_file_name, page_count, latest_approved_revision_id);
END
GO

-- Dynamic JSON DB browser (excludes payload_json LOB from leaf to save buffer pool RAM)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_DynamicJsonRecords_Workspace_DocType_UpdatedAt'
      AND object_id = OBJECT_ID(N'dbo.DynamicJsonRecords')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_DynamicJsonRecords_Workspace_DocType_UpdatedAt
        ON dbo.DynamicJsonRecords (workspace_id, document_type_id, updated_at DESC)
        INCLUDE (record_id, document_id, document_type_version_id, approved_revision_id, source_run_id, commit_version, committed_at);
END
GO

-- Excel Export History per Document (supports stale check via approved_revision_id)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_ExcelExportArtifacts_Document_CreatedAt'
      AND object_id = OBJECT_ID(N'dbo.ExcelExportArtifacts')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_ExcelExportArtifacts_Document_CreatedAt
        ON dbo.ExcelExportArtifacts (document_id, created_at DESC)
        INCLUDE (export_id, approved_revision_id, revision_number, file_name, file_size_bytes);
END
GO

-- Audit Timeline (Document-scoped)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AuditEvents_Workspace_Document_EventId'
      AND object_id = OBJECT_ID(N'dbo.AuditEvents')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_AuditEvents_Workspace_Document_EventId
        ON dbo.AuditEvents (workspace_id, document_id, audit_event_id DESC)
        INCLUDE (entity_type, entity_id, event_type, actor_id, actor_role, correlation_id, created_at)
        WHERE document_id IS NOT NULL;
END
GO

-- Audit Timeline (Workspace-scoped & event_type filter)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_AuditEvents_Workspace_EventType_EventId'
      AND object_id = OBJECT_ID(N'dbo.AuditEvents')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_AuditEvents_Workspace_EventType_EventId
        ON dbo.AuditEvents (workspace_id, event_type, audit_event_id DESC)
        INCLUDE (document_id, entity_type, entity_id, actor_id, actor_role, correlation_id, created_at);
END
GO

-- Idempotency TTL Reaper index
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_IdempotencyRecords_ExpiresAt'
      AND object_id = OBJECT_ID(N'dbo.IdempotencyRecords')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_IdempotencyRecords_ExpiresAt
        ON dbo.IdempotencyRecords (expires_at ASC);
END
GO

-- ----------------------------------------------------------------------------
-- 7. Buffer Pool Optimization for 1,536 MB Cap (Out-of-Row LOB Storage)
-- ----------------------------------------------------------------------------

EXEC sys.sp_tableoption N'dbo.ExtractionRuns',    'large value types out of row', '1';
EXEC sys.sp_tableoption N'dbo.DocumentRevisions', 'large value types out of row', '1';
EXEC sys.sp_tableoption N'dbo.DynamicJsonRecords','large value types out of row', '1';
EXEC sys.sp_tableoption N'dbo.AuditEvents',       'large value types out of row', '1';
GO

-- ----------------------------------------------------------------------------
-- 8. Append-Only Audit Trail Protection (Defense-in-Depth: Trigger + Role DENY)
-- ----------------------------------------------------------------------------

CREATE OR ALTER TRIGGER dbo.TR_AuditEvents_AppendOnly
ON dbo.AuditEvents
INSTEAD OF UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    THROW 50001, N'dbo.AuditEvents is append-only. UPDATE and DELETE operations are forbidden (BR-17).', 1;
END
GO

-- Least-privilege application database role for .NET 10 runtime login
IF DATABASE_PRINCIPAL_ID(N'dococr_app_role') IS NULL
BEGIN
    CREATE ROLE [dococr_app_role];
END
GO

GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Workspaces               TO [dococr_app_role];
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.WorkspaceProviderConfigs TO [dococr_app_role];
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.DocumentTypes            TO [dococr_app_role];
GRANT SELECT, INSERT                 ON dbo.DocumentTypeVersions     TO [dococr_app_role];
GRANT SELECT, INSERT                 ON dbo.ExcelTemplates           TO [dococr_app_role];
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.OutputDestinationConfigs TO [dococr_app_role];
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Documents                TO [dococr_app_role];
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.ProcessingQueueItems     TO [dococr_app_role];
GRANT SELECT, INSERT                 ON dbo.ExtractionRuns           TO [dococr_app_role];
GRANT SELECT, INSERT                 ON dbo.DocumentRevisions        TO [dococr_app_role];
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.DynamicJsonRecords       TO [dococr_app_role];
GRANT SELECT, INSERT                 ON dbo.ExcelExportArtifacts     TO [dococr_app_role];
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.IdempotencyRecords       TO [dococr_app_role];
GRANT SELECT                         ON dbo.SchemaMigrations         TO [dococr_app_role];

-- Strict append-only permissions on AuditEvents (and immutable tables)
GRANT SELECT, INSERT ON dbo.AuditEvents TO [dococr_app_role];
DENY  UPDATE, DELETE ON dbo.AuditEvents TO [dococr_app_role];
DENY  UPDATE, DELETE ON dbo.DocumentTypeVersions TO [dococr_app_role];
DENY  UPDATE, DELETE ON dbo.ExtractionRuns       TO [dococr_app_role];
DENY  UPDATE, DELETE ON dbo.DocumentRevisions    TO [dococr_app_role];
DENY  UPDATE, DELETE ON dbo.ExcelExportArtifacts TO [dococr_app_role];
GO

-- ----------------------------------------------------------------------------
-- 9. Record Migration
-- ----------------------------------------------------------------------------

IF NOT EXISTS (SELECT 1 FROM dbo.SchemaMigrations WHERE migration_id = '001_initial_schema')
BEGIN
    INSERT INTO dbo.SchemaMigrations (migration_id, description)
    VALUES ('001_initial_schema', N'Initial 14-table schema, single-queue filtered unique index, append-only audit trail');
END
GO
