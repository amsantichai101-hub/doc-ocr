# Queue Locking, Idempotent Commit & Migration Runbook (SQL Server 2022)

> **Owner:** Strata (Phase 2.2 Handoff to Forge & Bastion for Phase 3)
> **Preconditions:** All connections MUST keep `ANSI_NULLS ON` and `QUOTED_IDENTIFIER ON` (default in Microsoft.Data.SqlClient; pass `-I` when using `sqlcmd`). Database uses `READ_COMMITTED_SNAPSHOT ON`.
> **Verification Status:** All T-SQL patterns are statically reviewed against SQL Server 2022 locking semantics; live concurrency tests and `STATISTICS IO` / Execution Plan verification are pending Bastion's Docker SQL Server container.

---

## 1. Atomic Queue Claim Queries (Dual-Lane)

### 1.1 Lane A: `LOCAL_CPU` Single-Queue Claim (`concurrency = 1`)

**Why `sp_getapplock` + `IF EXISTS` + Filtered Unique Index?**
- `WITH (UPDLOCK, READPAST, ROWLOCK)` alone on `WHERE status = 'QUEUED'` skips `PROCESSING` rows, so a second concurrent worker would claim a second queued row and trip `UX_ProcessingQueueItems_LocalCpu_SingleActive` (Error `2601`).
- Pairing a non-blocking transaction-scoped `sp_getapplock` (`@LockTimeout = 0`) + active check eliminates noisy Error `2601` storms, while `UX_ProcessingQueueItems_LocalCpu_SingleActive` remains the unbreakable physical safety net.

```sql
-- Parameters:
--   @LeaseOwner     NVARCHAR(128)  e.g. CONCAT(HOST_NAME(), ':', @ProcessId)
--   @LeaseSeconds   INT            default 60

SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRANSACTION;

DECLARE @lockResult INT;
EXEC @lockResult = sys.sp_getapplock
    @Resource    = N'dococr:queue:LOCAL_CPU',
    @LockMode    = 'Exclusive',
    @LockOwner   = 'Transaction',
    @LockTimeout = 0;

-- Another worker is currently executing the claim critical section
IF @lockResult < 0
BEGIN
    ROLLBACK TRANSACTION;
    RETURN;
END

-- Hard check: if 1 LOCAL_CPU job is already PROCESSING, do not claim another
IF EXISTS (
    SELECT 1
    FROM dbo.ProcessingQueueItems WITH (UPDLOCK, HOLDLOCK)
    WHERE queue_lane = 'LOCAL_CPU'
      AND status     = 'PROCESSING'
)
BEGIN
    COMMIT TRANSACTION;
    RETURN;
END

DECLARE @NowUtc DATETIME2(3) = SYSUTCDATETIME();
DECLARE @LeaseUntil DATETIME2(3) = DATEADD(SECOND, @LeaseSeconds, @NowUtc);

;WITH NextJob AS (
    SELECT TOP (1)
        job_id,
        queue_seq,
        workspace_id,
        document_id,
        queue_lane,
        provider_type,
        processing_mode,
        model_snapshot_json,
        status,
        progress_stage,
        total_pages,
        attempt_number,
        lease_owner,
        lease_expires_at,
        started_at
    FROM dbo.ProcessingQueueItems WITH (UPDLOCK, READPAST, ROWLOCK)
    WHERE queue_lane = 'LOCAL_CPU'
      AND status     = 'QUEUED'
    ORDER BY queue_seq ASC
)
UPDATE NextJob
SET status           = 'PROCESSING',
    progress_stage   = 'OCR_RUNNING',
    lease_owner      = @LeaseOwner,
    lease_expires_at = @LeaseUntil,
    started_at       = @NowUtc
OUTPUT
    inserted.job_id,
    inserted.queue_seq,
    inserted.workspace_id,
    inserted.document_id,
    inserted.provider_type,
    inserted.processing_mode,
    inserted.model_snapshot_json,
    inserted.total_pages,
    inserted.attempt_number,
    inserted.lease_expires_at;

COMMIT TRANSACTION;
```

**Defensive App Handling:** If a rogue caller bypasses `sp_getapplock`, SQL Server raises Error `2601` (unique index violation on `UX_ProcessingQueueItems_LocalCpu_SingleActive`). Worker treats `2601` as "slot busy, sleep and retry next poll tick".

---

### 1.2 Lane B: `FOUNDRY` Independent Concurrent Claim (`concurrency = 2..4`)

No `sp_getapplock` is needed because `FOUNDRY` allows parallel workers and never touches the `LOCAL_CPU` filtered unique index. `UPDLOCK, READPAST, ROWLOCK` on `IX_ProcessingQueueItems_Claim_Queued` lets multiple workers grab distinct FIFO jobs concurrently with zero blocking.

```sql
-- Parameters:
--   @LeaseOwner     NVARCHAR(128)
--   @LeaseSeconds   INT            default 60

SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @NowUtc DATETIME2(3) = SYSUTCDATETIME();
DECLARE @LeaseUntil DATETIME2(3) = DATEADD(SECOND, @LeaseSeconds, @NowUtc);

BEGIN TRANSACTION;

;WITH NextJob AS (
    SELECT TOP (1)
        job_id,
        queue_seq,
        workspace_id,
        document_id,
        provider_type,
        processing_mode,
        model_snapshot_json,
        status,
        progress_stage,
        total_pages,
        attempt_number,
        lease_owner,
        lease_expires_at,
        started_at
    FROM dbo.ProcessingQueueItems WITH (UPDLOCK, READPAST, ROWLOCK)
    WHERE queue_lane = 'FOUNDRY'
      AND status     = 'QUEUED'
    ORDER BY queue_seq ASC
)
UPDATE NextJob
SET status           = 'PROCESSING',
    progress_stage   = CASE WHEN processing_mode = 'OCR' THEN 'OCR_RUNNING' ELSE 'LLM_RUNNING' END,
    lease_owner      = @LeaseOwner,
    lease_expires_at = @LeaseUntil,
    started_at       = @NowUtc
OUTPUT
    inserted.job_id,
    inserted.queue_seq,
    inserted.workspace_id,
    inserted.document_id,
    inserted.provider_type,
    inserted.processing_mode,
    inserted.model_snapshot_json,
    inserted.total_pages,
    inserted.attempt_number,
    inserted.lease_expires_at;

COMMIT TRANSACTION;
```

### 1.3 Deterministic FIFO Queue Position Query (`GET /jobs`)

```sql
-- Uses IX_ProcessingQueueItems_Dashboard (covering seek on workspace_id, queue_lane, status, queue_seq)
SELECT
    q.job_id,
    q.document_id,
    q.queue_lane,
    q.provider_type,
    q.processing_mode,
    q.status,
    q.progress_stage,
    q.current_page,
    q.total_pages,
    CASE
        WHEN q.status = 'QUEUED' AND q.queue_lane = 'LOCAL_CPU'
            THEN ROW_NUMBER() OVER (
                PARTITION BY q.queue_lane, q.status
                ORDER BY q.queue_seq ASC
            )
        ELSE NULL
    END AS queue_position,
    q.enqueued_at,
    q.started_at,
    q.completed_at
FROM dbo.ProcessingQueueItems AS q
WHERE q.workspace_id = @WorkspaceId
  AND (@Lane IS NULL OR q.queue_lane = @Lane)
  AND (@Status IS NULL OR q.status = @Status)
ORDER BY q.queue_seq ASC;
```

*(Note: For global Local CPU FIFO position across workspaces, compute `1 + COUNT(*)` on `WHERE queue_lane = 'LOCAL_CPU' AND status = 'QUEUED' AND queue_seq < q.queue_seq` using `IX_ProcessingQueueItems_Claim_Queued`.)*

---

## 2. Lease Renewal (Heartbeat), Cancel & Stuck-Job Recovery

### 2.1 Heartbeat / Lease Renewal (Every 20s while `PROCESSING`)

Returns `cancel_requested` in the same round trip so the worker detects best-effort cancel immediately. If `@@ROWCOUNT = 0`, the lease was lost/reaped and the worker MUST abort execution without writing `ExtractionRuns`.

```sql
-- Parameters: @JobId, @LeaseOwner, @LeaseSeconds (60), @ProgressStage, @CurrentPage
DECLARE @NowUtc DATETIME2(3) = SYSUTCDATETIME();

UPDATE dbo.ProcessingQueueItems
SET lease_expires_at = DATEADD(SECOND, @LeaseSeconds, @NowUtc),
    progress_stage   = COALESCE(@ProgressStage, progress_stage),
    current_page     = COALESCE(@CurrentPage, current_page)
OUTPUT inserted.cancel_requested, inserted.lease_expires_at
WHERE job_id      = @JobId
  AND status      = 'PROCESSING'
  AND lease_owner = @LeaseOwner;
```

### 2.2 Cancel Job (`QUEUED` immediate vs `PROCESSING` best-effort)

```sql
-- Parameters: @WorkspaceId, @JobId, @ActorId, @ActorRole, @CorrelationId
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @NowUtc DATETIME2(3) = SYSUTCDATETIME();

BEGIN TRANSACTION;

DECLARE @Changed TABLE (
    job_id           UNIQUEIDENTIFIER,
    document_id      UNIQUEIDENTIFIER,
    old_status       VARCHAR(16),
    new_status       VARCHAR(16),
    cancel_requested BIT
);

UPDATE dbo.ProcessingQueueItems
SET status = CASE WHEN status = 'QUEUED' THEN 'CANCELLED' ELSE status END,
    progress_stage = CASE WHEN status = 'QUEUED' THEN 'CANCELLED' ELSE progress_stage END,
    cancel_requested = 1,
    completed_at = CASE WHEN status = 'QUEUED' THEN @NowUtc ELSE completed_at END
OUTPUT
    inserted.job_id,
    inserted.document_id,
    deleted.status,
    inserted.status,
    inserted.cancel_requested
INTO @Changed
WHERE workspace_id = @WorkspaceId
  AND job_id       = @JobId
  AND status IN ('QUEUED', 'PROCESSING')
  AND (@ActorRole = 'WORKSPACE_ADMIN' OR requested_by_actor = @ActorId);

IF EXISTS (SELECT 1 FROM @Changed WHERE new_status = 'CANCELLED')
BEGIN
    INSERT INTO dbo.AuditEvents (
        workspace_id, document_id, entity_type, entity_id,
        event_type, actor_id, actor_role, correlation_id, payload_json
    )
    SELECT
        @WorkspaceId, c.document_id, 'ProcessingQueueItem', CAST(c.job_id AS NVARCHAR(128)),
        'job_cancelled', @ActorId, @ActorRole, @CorrelationId,
        N'{"previousStatus":"QUEUED","mode":"immediate"}'
    FROM @Changed AS c;
END

SELECT job_id, old_status, new_status, cancel_requested FROM @Changed;

COMMIT TRANSACTION;
```

### 2.3 Stuck-Job Crash-Recovery Reaper (Run on API Startup + Every 30s)

Marks expired `PROCESSING` jobs as `FAILED` (`WORKER_CRASH_RECOVERED`) instead of auto-retrying (prevents OOM crash loops on Local CPU per Blueprint 5.3) and logs `job_failed` in the same transaction. Uses filtered index `IX_ProcessingQueueItems_LeaseExpiry`.

```sql
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @NowUtc DATETIME2(3) = SYSUTCDATETIME();
DECLARE @Reaped TABLE (
    job_id           UNIQUEIDENTIFIER,
    workspace_id     UNIQUEIDENTIFIER,
    document_id      UNIQUEIDENTIFIER,
    queue_lane       VARCHAR(16),
    prev_lease_owner NVARCHAR(128)
);

BEGIN TRANSACTION;

UPDATE q
SET status           = 'FAILED',
    progress_stage   = 'FAILED',
    error_code       = 'WORKER_CRASH_RECOVERED',
    error_message    = N'Worker lease expired before completion; slot released for recovery.',
    completed_at     = @NowUtc
OUTPUT
    inserted.job_id,
    inserted.workspace_id,
    inserted.document_id,
    inserted.queue_lane,
    deleted.lease_owner
INTO @Reaped
FROM dbo.ProcessingQueueItems AS q WITH (UPDLOCK, READPAST, ROWLOCK)
WHERE q.status = 'PROCESSING'
  AND q.lease_expires_at < @NowUtc;

INSERT INTO dbo.AuditEvents (
    workspace_id, document_id, entity_type, entity_id,
    event_type, actor_id, actor_role, correlation_id, payload_json
)
SELECT
    r.workspace_id,
    r.document_id,
    'ProcessingQueueItem',
    CAST(r.job_id AS NVARCHAR(128)),
    'job_failed',
    N'lease-reaper',
    'SYSTEM',
    NULL,
    CONCAT(
        N'{"errorCode":"WORKER_CRASH_RECOVERED","lane":"', r.queue_lane,
        N'","previousLeaseOwner":"', STRING_ESCAPE(ISNULL(r.prev_lease_owner, N'unknown'), 'json'), N'"}'
    )
FROM @Reaped AS r;

SELECT * FROM @Reaped;

COMMIT TRANSACTION;
```

---

## 3. Idempotent Approve + Dynamic JSON Upsert (`DynamicJsonRecords`)

Executes BR-06 + BR-16 + BR-17 + `Idempotency-Key` atomically in **one transaction**:
1. Checks `IdempotencyRecords` (returns cached response if `request_hash` matches; returns `IDEMPOTENCY_CONFLICT` if hash differs).
2. Verifies optimistic concurrency on `Documents.row_version` (`CONCURRENCY_CONFLICT` on mismatch).
3. Inserts `DocumentRevisions (revision_kind = 'APPROVED', is_valid = 1)` (DB rejects if `is_valid = 0`).
4. Updates `Documents` (`review_status = 'APPROVED'`, `current_revision_id`, `latest_approved_revision_id`).
5. When `@CommitDb = 1`, performs idempotent upsert on `DynamicJsonRecords` (`commit_version + 1` on re-approval; no-op if `approved_revision_id` is already committed).
6. Appends `document_approved` (and `json_db_saved`) to `AuditEvents`.
7. Stores `IdempotencyRecords` (24h TTL).

```sql
-- Precondition: .NET Validation Engine has already verified schema & required fields (BR-16)
-- Parameters:
--   @WorkspaceId, @DocumentId, @ExpectedRowVersion (BINARY(8)),
--   @DataJson (NVARCHAR(MAX)), @SourceRunId (UNIQUEIDENTIFIER NULL),
--   @CommitDb (BIT), @ActorId, @ActorRole, @CorrelationId,
--   @IdempotencyKey (NVARCHAR(128) NULL), @RequestHash (CHAR(64) NULL)

SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @NowUtc DATETIME2(3) = SYSUTCDATETIME();
DECLARE @Scope VARCHAR(64) = 'APPROVE_DOCUMENT';

BEGIN TRANSACTION;

-- 1) Idempotency check (hold UPDLOCK on key if present)
IF @IdempotencyKey IS NOT NULL
BEGIN
    DECLARE @ExistingHash CHAR(64), @ExistingStatus SMALLINT, @ExistingBody NVARCHAR(MAX);

    SELECT
        @ExistingHash   = request_hash,
        @ExistingStatus = response_status_code,
        @ExistingBody   = response_body_json
    FROM dbo.IdempotencyRecords WITH (UPDLOCK, HOLDLOCK)
    WHERE workspace_id    = @WorkspaceId
      AND scope           = @Scope
      AND idempotency_key = @IdempotencyKey
      AND expires_at      > @NowUtc;

    IF @ExistingHash IS NOT NULL
    BEGIN
        COMMIT TRANSACTION;
        IF @ExistingHash <> @RequestHash
            SELECT 'IDEMPOTENCY_CONFLICT' AS outcome, 409 AS status_code, NULL AS response_body_json;
        ELSE
            SELECT 'IDEMPOTENCY_REPLAY' AS outcome, @ExistingStatus AS status_code, @ExistingBody AS response_body_json;
        RETURN;
    END
END

-- 2) Lock target Document and validate ROWVERSION
DECLARE @DocTypeId UNIQUEIDENTIFIER, @DocTypeVerId UNIQUEIDENTIFIER, @CurrentRowVer BINARY(8);

SELECT
    @DocTypeId     = document_type_id,
    @DocTypeVerId  = document_type_version_id,
    @CurrentRowVer = row_version
FROM dbo.Documents WITH (UPDLOCK, ROWLOCK)
WHERE workspace_id = @WorkspaceId
  AND document_id  = @DocumentId;

IF @DocTypeId IS NULL
BEGIN
    ROLLBACK TRANSACTION;
    SELECT 'NOT_FOUND' AS outcome, 404 AS status_code;
    RETURN;
END

IF @CurrentRowVer <> @ExpectedRowVersion
BEGIN
    ROLLBACK TRANSACTION;
    SELECT 'CONCURRENCY_CONFLICT' AS outcome, 409 AS status_code;
    RETURN;
END

-- 3) Allocate next revision_number under document lock and insert APPROVED revision
DECLARE @NextRevNum INT;
SELECT @NextRevNum = ISNULL(MAX(revision_number), 0) + 1
FROM dbo.DocumentRevisions WITH (UPDLOCK, HOLDLOCK)
WHERE document_id = @DocumentId;

-- Note: NEWSEQUENTIALID() is valid only in column DEFAULTs; use NEWID() or pass @NewRevisionId from .NET
-- (clustering is on row_seq BIGINT IDENTITY, so non-sequential GUIDs cause zero page splits)
DECLARE @NewRevisionId UNIQUEIDENTIFIER = NEWID();

INSERT INTO dbo.DocumentRevisions (
    revision_id, workspace_id, document_id, document_type_version_id,
    revision_number, revision_kind, source_run_id,
    data_json, is_valid, validation_errors_json,
    created_by_actor, created_by_role, created_at
)
VALUES (
    @NewRevisionId, @WorkspaceId, @DocumentId, @DocTypeVerId,
    @NextRevNum, 'APPROVED', @SourceRunId,
    @DataJson, 1, N'[]',
    @ActorId, @ActorRole, @NowUtc
);

-- 4) Advance Document state + pointers
UPDATE dbo.Documents
SET review_status               = 'APPROVED',
    current_revision_id         = @NewRevisionId,
    latest_approved_revision_id = @NewRevisionId,
    updated_at                  = @NowUtc
WHERE workspace_id = @WorkspaceId
  AND document_id  = @DocumentId;

INSERT INTO dbo.AuditEvents (
    workspace_id, document_id, entity_type, entity_id,
    event_type, actor_id, actor_role, correlation_id, payload_json, created_at
)
VALUES (
    @WorkspaceId, @DocumentId, 'DocumentRevision', CAST(@NewRevisionId AS NVARCHAR(128)),
    'document_approved', @ActorId, @ActorRole, @CorrelationId,
    CONCAT(N'{"revisionNumber":', @NextRevNum, N'}'),
    @NowUtc
);

-- 5) Optional Atomic Dynamic JSON DB Upsert (BR-06)
DECLARE @RecordId UNIQUEIDENTIFIER = NULL;
DECLARE @CommitVersion INT = NULL;
DECLARE @AlreadyUpToDate BIT = 0;

IF @CommitDb = 1
BEGIN
    DECLARE @ExistingRecordId UNIQUEIDENTIFIER, @ExistingApprovedRevId UNIQUEIDENTIFIER;

    SELECT
        @ExistingRecordId      = record_id,
        @ExistingApprovedRevId = approved_revision_id,
        @CommitVersion         = commit_version
    FROM dbo.DynamicJsonRecords WITH (UPDLOCK, HOLDLOCK)
    WHERE document_id = @DocumentId;

    IF @ExistingRecordId IS NULL
    BEGIN
        SET @RecordId = NEWID();
        SET @CommitVersion = 1;

        INSERT INTO dbo.DynamicJsonRecords (
            record_id, workspace_id, document_id, document_type_id,
            document_type_version_id, approved_revision_id, source_run_id,
            commit_version, last_idempotency_key, payload_json,
            committed_by_actor, committed_at, updated_at
        )
        VALUES (
            @RecordId, @WorkspaceId, @DocumentId, @DocTypeId,
            @DocTypeVerId, @NewRevisionId, @SourceRunId,
            1, @IdempotencyKey, @DataJson,
            @ActorId, @NowUtc, @NowUtc
        );
    END
    ELSE IF @ExistingApprovedRevId = @NewRevisionId
    BEGIN
        SET @RecordId = @ExistingRecordId;
        SET @AlreadyUpToDate = 1;
    END
    ELSE
    BEGIN
        SET @RecordId = @ExistingRecordId;
        SET @CommitVersion = @CommitVersion + 1;

        UPDATE dbo.DynamicJsonRecords
        SET approved_revision_id = @NewRevisionId,
            source_run_id        = @SourceRunId,
            commit_version       = @CommitVersion,
            last_idempotency_key = @IdempotencyKey,
            payload_json         = @DataJson,
            committed_by_actor   = @ActorId,
            updated_at           = @NowUtc
        WHERE record_id = @ExistingRecordId;
    END

    IF @AlreadyUpToDate = 0
    BEGIN
        INSERT INTO dbo.AuditEvents (
            workspace_id, document_id, entity_type, entity_id,
            event_type, actor_id, actor_role, correlation_id, payload_json, created_at
        )
        VALUES (
            @WorkspaceId, @DocumentId, 'DynamicJsonRecord', CAST(@RecordId AS NVARCHAR(128)),
            'json_db_saved', @ActorId, @ActorRole, @CorrelationId,
            CONCAT(N'{"commitVersion":', @CommitVersion, N',"revisionNumber":', @NextRevNum, N'}'),
            @NowUtc
        );
    END
END

-- 6) Persist IdempotencyRecord (24h TTL) if key provided
IF @IdempotencyKey IS NOT NULL
BEGIN
    DECLARE @ResponseJson NVARCHAR(MAX) = CONCAT(
        N'{"approvedRevisionId":"', CAST(@NewRevisionId AS NVARCHAR(36)),
        N'","revisionNumber":', @NextRevNum,
        CASE WHEN @RecordId IS NOT NULL
             THEN CONCAT(N',"recordId":"', CAST(@RecordId AS NVARCHAR(36)), N'","commitVersion":', @CommitVersion)
             ELSE N'' END,
        N'}'
    );

    MERGE dbo.IdempotencyRecords WITH (HOLDLOCK) AS target
    USING (SELECT @WorkspaceId AS workspace_id, @Scope AS scope, @IdempotencyKey AS idempotency_key) AS src
       ON target.workspace_id = src.workspace_id
      AND target.scope = src.scope
      AND target.idempotency_key = src.idempotency_key
    WHEN MATCHED THEN
        UPDATE SET
            request_hash         = @RequestHash,
            response_status_code = 200,
            response_body_json   = @ResponseJson,
            created_at           = @NowUtc,
            expires_at           = DATEADD(HOUR, 24, @NowUtc)
    WHEN NOT MATCHED THEN
        INSERT (workspace_id, scope, idempotency_key, request_hash, response_status_code, response_body_json, created_at, expires_at)
        VALUES (@WorkspaceId, @Scope, @IdempotencyKey, @RequestHash, 200, @ResponseJson, @NowUtc, DATEADD(HOUR, 24, @NowUtc));
END

SELECT
    'OK'           AS outcome,
    200            AS status_code,
    @NewRevisionId AS approved_revision_id,
    @NextRevNum    AS revision_number,
    @RecordId      AS record_id,
    @CommitVersion AS commit_version,
    @AlreadyUpToDate AS already_up_to_date;

COMMIT TRANSACTION;
```

### 3.1 Batched Idempotency TTL Cleanup (Hourly Background Job)

```sql
-- Uses IX_IdempotencyRecords_ExpiresAt; deletes in small batches to avoid log/lock spikes
DELETE TOP (500)
FROM dbo.IdempotencyRecords
WHERE expires_at < SYSUTCDATETIME();
```

---

## 4. Phase 3 Migration, Rollback & Live Verification Plan

### 4.1 Migration Runner Strategy (Important for Forge)
- **Pick ONE schema owner:** Use raw versioned SQL scripts (`db/migrations/*.sql` via `DbUp` or startup SQL runner) as the single source of truth, and map EF Core entities to the existing tables (`HasNoTrigger` is NOT needed on `AuditEvents` since EF Core never updates/deletes it; use `.ToTable("AuditEvents", tb => tb.HasTrigger("TR_AuditEvents_AppendOnly"))` if EF Core outputs `OUTPUT` clauses on `AuditEvents`!).
  - **SQL Server + EF Core Critical Note:** EF Core 7+ uses `INSERT ... OUTPUT` by default, which SQL Server rejects on tables with triggers unless `tb.HasTrigger("TR_AuditEvents_AppendOnly")` is configured in `OnModelCreating`! Forge MUST add `.ToTable("AuditEvents", tb => tb.HasTrigger("TR_AuditEvents_AppendOnly"))` if inserting `AuditEvents` via EF Core (or insert via Dapper/raw SQL without `OUTPUT`).
- Do **not** run both `dotnet ef database update` and raw SQL migrations on the same tables.

### 4.2 Ordered Commands for Bastion's Docker SQL Server (Phase 3 / U1-U2)

```powershell
# 1. Create database DocOcr if not exists
sqlcmd -S 127.0.0.1,1433 -U sa -P $env:MSSQL_SA_PASSWORD -C -I -Q "IF DB_ID(N'DocOcr') IS NULL CREATE DATABASE [DocOcr];"

# 2. Apply initial schema (note -I enables QUOTED_IDENTIFIER ON)
sqlcmd -S 127.0.0.1,1433 -U sa -P $env:MSSQL_SA_PASSWORD -d DocOcr -C -I -b -i C:\Users\PC\OpenBot\Shared\doc-ocr\db\migrations\001_initial_schema.sql

# 3. Verify idempotency (re-run must exit 0 with zero errors)
sqlcmd -S 127.0.0.1,1433 -U sa -P $env:MSSQL_SA_PASSWORD -d DocOcr -C -I -b -i C:\Users\PC\OpenBot\Shared\doc-ocr\db\migrations\001_initial_schema.sql

# 4. Apply dev seed (and re-run to verify idempotency)
sqlcmd -S 127.0.0.1,1433 -U sa -P $env:MSSQL_SA_PASSWORD -d DocOcr -C -I -b -i C:\Users\PC\OpenBot\Shared\doc-ocr\db\migrations\002_seed_dev.sql
sqlcmd -S 127.0.0.1,1433 -U sa -P $env:MSSQL_SA_PASSWORD -d DocOcr -C -I -b -i C:\Users\PC\OpenBot\Shared\doc-ocr\db\migrations\002_seed_dev.sql

# 5. Dev-only rollback test (verify clean teardown + re-apply)
sqlcmd -S 127.0.0.1,1433 -U sa -P $env:MSSQL_SA_PASSWORD -d DocOcr -C -I -b -i C:\Users\PC\OpenBot\Shared\doc-ocr\db\migrations\001_rollback.sql
```

### 4.3 Mandatory Live Verification Gates (Run Once Docker SQL Server Is Up)

| # | Gate | Verification Query / Test | Expected Result |
| :--- | :--- | :--- | :--- |
| V1 | Memory Cap & RCSI | `SELECT value_in_use FROM sys.configurations WHERE name = N'max server memory (MB)'; SELECT is_read_committed_snapshot_on FROM sys.databases WHERE name = N'DocOcr';` | `1536` and `1` |
| V2 | Table & Seed Count | Count 15 tables (`14` domain + `SchemaMigrations`); verify `default-workspace`, `LOCAL_CPU` config, `นามบัตร`, `ใบเสร็จ` exist with `current_version_id IS NOT NULL` | Exact counts, 0 duplicate rows on re-seed |
| V3 | **BR-12** Single-Queue Lock | Insert 2 `LOCAL_CPU` jobs with `status='PROCESSING'` in separate sessions | 2nd insert fails with SQL Error **`2601`** (`UX_ProcessingQueueItems_LocalCpu_SingleActive`) |
| V4 | **BR-09 / BR-11** Guard | Insert `LOCAL_CPU + VISION` job; insert `LOCAL_CPU` job with `total_pages=6` | Both fail with SQL Error **`547`** (`CHECK` constraint) |
| V5 | **BR-05 / BR-07** Destination | Insert `OutputDestinationConfigs` with `(0, 0)`; insert `(0, 1, NULL)` | Both fail with SQL Error **`547`** |
| V6 | **BR-16 / BR-06** Approval Gate | Insert `DocumentRevisions (APPROVED, is_valid=0)`; insert `DynamicJsonRecords` pointing to a `DRAFT` revision | Both fail with SQL Error **`547`** |
| V7 | **BR-17** Append-Only Audit | Run `UPDATE dbo.AuditEvents SET event_type='x'` and `DELETE FROM dbo.AuditEvents` | Both fail with SQL Error **`50001`** (`TR_AuditEvents_AppendOnly`) + permission error under `dococr_app_role` |
| V8 | Execution Plan & Index Seek | Run Claim (`LOCAL_CPU` & `FOUNDRY`), Lease Reaper, Document List, Audit Timeline with `SET STATISTICS IO, TIME ON` and `SHOWPLAN_XML` | **Index Seek** on `IX_ProcessingQueueItems_Claim_Queued`, `IX_ProcessingQueueItems_LeaseExpiry`, `IX_Documents_*`, `IX_AuditEvents_*` (zero Table/Clustered Scan) |

---

## 5. Static vs Pending Live Verification Boundary

- **Verified Statically (Complete in Phase 2.2):**
  - All 14 Blueprint entities + `SchemaMigrations`, column types, PK/FK graph, zero multiple cascade paths (`ON DELETE NO ACTION`), circular back-pointer FK creation/drop ordering, `ISJSON(...) = 1` checks, persisted computed column `APPROVED` FK pattern, Filtered Unique Indexes, `sp_tableoption` LOB out-of-row, trigger + least-privilege role append-only defense, idempotency guards, and SQL Server 2022 T-SQL syntax.
- **Pending Live Test on Bastion's Docker SQL Server (Phase 3 / U2):**
  - Actual execution of `001_initial_schema.sql` -> re-run -> `002_seed_dev.sql` -> re-run -> `001_rollback.sql` -> re-apply.
  - Execution of Verification Gates V1-V8 (including real concurrency test with 2 parallel `LOCAL_CPU` claim workers and `SHOWPLAN_XML` / `STATISTICS IO` inspection).
