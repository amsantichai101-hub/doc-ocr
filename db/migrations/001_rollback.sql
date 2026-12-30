/*
================================================================================
Rollback:  001_rollback.sql
WARNING:   FOR LOCAL DEV / TEST RESET ONLY. NEVER RUN ON PRODUCTION DATA.
Purpose:   Safely drops all objects created by 001_initial_schema.sql in strict
           reverse FK dependency order (breaking circular back-pointer FKs first).
Policy:    Idempotent (safe to re-run on partially initialized or clean DB).
================================================================================
*/

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO

IF DB_NAME() IN (N'master', N'tempdb', N'model', N'msdb')
BEGIN
    THROW 50000, N'Refusing to run 001_rollback.sql against a SQL Server system database.', 1;
END
GO

-- 1. Drop Append-Only trigger on AuditEvents before dropping tables
IF OBJECT_ID(N'dbo.TR_AuditEvents_AppendOnly', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_AuditEvents_AppendOnly;
END
GO

-- 2. Break circular back-pointer FKs first (Documents <-> DocumentRevisions, DocumentTypes <-> DocumentTypeVersions)
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Documents_CurrentRevision')
BEGIN
    ALTER TABLE dbo.Documents DROP CONSTRAINT FK_Documents_CurrentRevision;
END
GO

IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Documents_LatestApprovedRevision')
BEGIN
    ALTER TABLE dbo.Documents DROP CONSTRAINT FK_Documents_LatestApprovedRevision;
END
GO

IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_DocumentTypes_CurrentVersion')
BEGIN
    ALTER TABLE dbo.DocumentTypes DROP CONSTRAINT FK_DocumentTypes_CurrentVersion;
END
GO

-- 3. Drop tables in strict reverse dependency order (children before parents)
IF OBJECT_ID(N'dbo.IdempotencyRecords',       N'U') IS NOT NULL DROP TABLE dbo.IdempotencyRecords;
IF OBJECT_ID(N'dbo.AuditEvents',              N'U') IS NOT NULL DROP TABLE dbo.AuditEvents;
IF OBJECT_ID(N'dbo.ExcelExportArtifacts',     N'U') IS NOT NULL DROP TABLE dbo.ExcelExportArtifacts;
IF OBJECT_ID(N'dbo.DynamicJsonRecords',       N'U') IS NOT NULL DROP TABLE dbo.DynamicJsonRecords;
IF OBJECT_ID(N'dbo.DocumentRevisions',        N'U') IS NOT NULL DROP TABLE dbo.DocumentRevisions;
IF OBJECT_ID(N'dbo.ExtractionRuns',           N'U') IS NOT NULL DROP TABLE dbo.ExtractionRuns;
IF OBJECT_ID(N'dbo.ProcessingQueueItems',     N'U') IS NOT NULL DROP TABLE dbo.ProcessingQueueItems;
IF OBJECT_ID(N'dbo.Documents',                N'U') IS NOT NULL DROP TABLE dbo.Documents;
IF OBJECT_ID(N'dbo.OutputDestinationConfigs', N'U') IS NOT NULL DROP TABLE dbo.OutputDestinationConfigs;
IF OBJECT_ID(N'dbo.ExcelTemplates',           N'U') IS NOT NULL DROP TABLE dbo.ExcelTemplates;
IF OBJECT_ID(N'dbo.DocumentTypeVersions',     N'U') IS NOT NULL DROP TABLE dbo.DocumentTypeVersions;
IF OBJECT_ID(N'dbo.DocumentTypes',            N'U') IS NOT NULL DROP TABLE dbo.DocumentTypes;
IF OBJECT_ID(N'dbo.WorkspaceProviderConfigs', N'U') IS NOT NULL DROP TABLE dbo.WorkspaceProviderConfigs;
IF OBJECT_ID(N'dbo.Workspaces',               N'U') IS NOT NULL DROP TABLE dbo.Workspaces;
IF OBJECT_ID(N'dbo.SchemaMigrations',         N'U') IS NOT NULL DROP TABLE dbo.SchemaMigrations;
GO

-- 4. Drop application role if it exists and has no active role members
IF DATABASE_PRINCIPAL_ID(N'dococr_app_role') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM sys.database_role_members
        WHERE role_principal_id = DATABASE_PRINCIPAL_ID(N'dococr_app_role')
    )
    BEGIN
        DROP ROLE [dococr_app_role];
    END
END
GO
