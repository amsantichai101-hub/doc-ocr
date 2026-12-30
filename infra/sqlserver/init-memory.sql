-- =============================================================================
-- Idempotent SQL Server 2022 Local Dev Initialization
-- 1) Caps SQL Server `max server memory (MB)` to $(MAX_MEM_MB) (default 1536 MB)
--    so 16 GB host retains >= 4 GB headroom for Local AI workers.
-- 2) Creates database [$(DB_NAME)] (default DocOcrDb) if not present and sets
--    SIMPLE recovery model to prevent local dev transaction log growth.
--
-- Usage (inside container via sqlcmd):
--   /opt/mssql-tools18/bin/sqlcmd -S sqlserver,1433 -U sa -P "$MSSQL_SA_PASSWORD" -C -b \
--     -v DB_NAME="DocOcrDb" MAX_MEM_MB="1536" -i /init/init-memory.sql
-- Note: Do NOT add `:setvar` here; it would override `-v` flags. Unexpanded
-- `$(...)` tokens fall back safely to 1536 MB and DocOcrDb.
-- =============================================================================

SET NOCOUNT ON;
GO

DECLARE @rawMaxMem NVARCHAR(64) = N'$(MAX_MEM_MB)';
DECLARE @targetMemMb INT = CASE
    WHEN @rawMaxMem LIKE N'$%' OR LTRIM(RTRIM(@rawMaxMem)) = N'' THEN 1536
    ELSE CAST(@rawMaxMem AS INT)
END;

IF @targetMemMb < 512 OR @targetMemMb > 4096
BEGIN
    RAISERROR('MAX_MEM_MB (%d) is outside safe local dev bounds (512..4096).', 16, 1, @targetMemMb);
    RETURN;
END;

EXEC sp_configure 'show advanced options', 1;
RECONFIGURE;

EXEC sp_configure 'max server memory (MB)', @targetMemMb;
RECONFIGURE;

PRINT CONCAT('[doc-ocr init] Applied max server memory (MB) = ', @targetMemMb);
GO

DECLARE @rawDbName NVARCHAR(128) = N'$(DB_NAME)';
DECLARE @dbName SYSNAME = CASE
    WHEN @rawDbName LIKE N'$%' OR LTRIM(RTRIM(@rawDbName)) = N'' THEN N'DocOcrDb'
    ELSE @rawDbName
END;
DECLARE @sql NVARCHAR(MAX);

IF DB_ID(@dbName) IS NULL
BEGIN
    SET @sql = N'CREATE DATABASE ' + QUOTENAME(@dbName) + N';';
    EXEC sp_executesql @sql;
    PRINT CONCAT('[doc-ocr init] Created database ', @dbName);
END
ELSE
BEGIN
    PRINT CONCAT('[doc-ocr init] Database ', @dbName, ' already exists (no-op)');
END;

-- Keep local dev transaction log growth bounded
SET @sql = N'ALTER DATABASE ' + QUOTENAME(@dbName) + N' SET RECOVERY SIMPLE WITH NO_WAIT;';
EXEC sp_executesql @sql;
GO

-- Verification readout
DECLARE @rawDbNameCheck NVARCHAR(128) = N'$(DB_NAME)';
DECLARE @dbNameCheck SYSNAME = CASE
    WHEN @rawDbNameCheck LIKE N'$%' OR LTRIM(RTRIM(@rawDbNameCheck)) = N'' THEN N'DocOcrDb'
    ELSE @rawDbNameCheck
END;

SELECT
    name,
    CAST(value AS INT) AS configured_mb,
    CAST(value_in_use AS INT) AS value_in_use_mb
FROM sys.configurations
WHERE name = 'max server memory (MB)';

SELECT
    name AS database_name,
    state_desc,
    recovery_model_desc
FROM sys.databases
WHERE name = @dbNameCheck;
GO
