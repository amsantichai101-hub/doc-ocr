# Physical Database Design & ERD: Customizable Document OCR Platform (SQL Server 2022)

> **Owner:** Strata (Phase 2.2 Database Architecture)
> **Target Engine:** SQL Server 2022 (Docker Desktop on 16 GB RAM host, `max server memory = 1,536 MB`)
> **DDL Source:** `migrations/001_initial_schema.sql` (idempotent), `migrations/001_rollback.sql` (dev reset), `migrations/002_seed_dev.sql` (dev seed)
> **Verification Status:** Static T-SQL review verified against SQL Server 2022 rules; live execution, constraint tests, and `EXPLAIN`/execution plans await Bastion's Docker SQL Server instance (Phase 3 / U1-U2).

---

## 1. Workload Profile & 1,536 MB Memory Design Decisions

- **Read/Write Mix:** Write-bursty on queue claims, progress heartbeats, immutable runs/revisions, and append-only audit logs; read-heavy on Queue Dashboard, Document List, Split-View Detail, and Audit Timeline (SSE + 4s polling fallback).
- **Scale & Budget (MVP):** Single-node Docker SQL Server capped at **`max server memory = 1,536 MB`** (Docker container cap `2,048 MB`) so `>= 4.0 GB` stays free for `openthaiocr 2.2.1` (`431 MB`) and `llama-server` (`3,396 MB`) on a 16 GB RAM host `[verified: Benchmark]`.
- **Key Physical Storage Choices:**
  1. **Narrow 8-byte `BIGINT IDENTITY` Clustered Keys on Append-Heavy Tables:** `Documents`, `ProcessingQueueItems`, `ExtractionRuns`, `DocumentRevisions`, `DynamicJsonRecords`, and `ExcelExportArtifacts` keep their API-facing `UNIQUEIDENTIFIER` as `PRIMARY KEY NONCLUSTERED` and cluster on `row_seq` / `queue_seq BIGINT IDENTITY(1,1)`. Reason: random UUIDv4 and even `.NET 10` RFC 9562 UUIDv7 are **not monotonic** under SQL Server's `UNIQUEIDENTIFIER` byte-comparison order (bytes 10-15 sort first). Clustering on `BIGINT IDENTITY` eliminates random B-tree page splits and shrinks every nonclustered index leaf pointer from 16 bytes to 8 bytes, directly saving buffer pool RAM under the 1,536 MB cap.
  2. **Out-of-Row LOB Storage (`large value types out of row = 1`):** Applied to `ExtractionRuns`, `DocumentRevisions`, `DynamicJsonRecords`, and `AuditEvents` so multi-KB OCR text and JSON payloads stay off main 8 KB data pages. List/timeline scans pack densely into memory.
  3. **Zero Binary Blobs in SQL Server:** No `VARBINARY(MAX)` columns for documents, Excel templates, or exported `.xlsx` files. Only local non-webroot `storage_path`, `file_size_bytes`, and `sha256` metadata live in SQL Server.
  4. **Read Committed Snapshot Isolation (`RCSI`):** Enabled at DB level so dashboard/polling `SELECT` queries never block or get blocked by worker `UPDATE`/`INSERT` transactions, while queue claim queries still take explicit `UPDLOCK, READPAST, ROWLOCK`.
  5. **No Cascade Delete Paths:** All FKs use `ON DELETE NO ACTION` to prevent SQL Server Error 1785 (multiple cascade paths) and enforce BR-04 (archive instead of hard delete).

---

## 2. Physical ERD (Mermaid)

```mermaid
erDiagram
    Workspaces {
        uniqueidentifier workspace_id PK
        nvarchar slug UK
        nvarchar name
        bit is_active
    }

    WorkspaceProviderConfigs {
        uniqueidentifier workspace_id PK,FK
        varchar active_provider
        nvarchar ocr_model
        nvarchar llm_model
        nvarchar vision_model
        nvarchar provider_settings_json
        nvarchar secret_ref
        rowversion row_version
    }

    DocumentTypes {
        uniqueidentifier document_type_id PK
        uniqueidentifier workspace_id FK
        nvarchar name
        varchar default_processing_mode
        varchar status
        uniqueidentifier current_version_id FK
        rowversion row_version
    }

    DocumentTypeVersions {
        uniqueidentifier document_type_version_id PK
        uniqueidentifier document_type_id FK
        int version_number
        nvarchar schema_json
        char schema_hash
    }

    ExcelTemplates {
        uniqueidentifier excel_template_id PK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_type_id FK
        int version_number
        nvarchar storage_path
        bigint file_size_bytes
        char sha256
        nvarchar sheets_metadata_json
    }

    OutputDestinationConfigs {
        uniqueidentifier destination_config_id PK
        uniqueidentifier document_type_id FK
        uniqueidentifier document_type_version_id UK,FK
        bit enable_dynamic_json_db
        bit enable_excel_export
        uniqueidentifier excel_template_id FK
        nvarchar excel_mapping_json
    }

    Documents {
        bigint row_seq "UQ Clustered"
        uniqueidentifier document_id PK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_type_id FK
        uniqueidentifier document_type_version_id FK
        varchar content_type
        bigint file_size_bytes
        int page_count
        varchar review_status
        uniqueidentifier current_revision_id FK
        uniqueidentifier latest_approved_revision_id FK
        rowversion row_version
    }

    ProcessingQueueItems {
        bigint queue_seq "UQ Clustered"
        uniqueidentifier job_id PK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_id FK
        varchar queue_lane
        varchar provider_type
        varchar processing_mode
        varchar status
        bit cancel_requested
        nvarchar lease_owner
        datetime2 lease_expires_at
        uniqueidentifier parent_job_id FK
        nvarchar idempotency_key
    }

    ExtractionRuns {
        bigint row_seq "UQ Clustered"
        uniqueidentifier run_id PK
        uniqueidentifier job_id UK,FK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_id FK
        uniqueidentifier document_type_version_id FK
        int run_number
        varchar run_status
        nvarchar raw_ocr_text
        nvarchar extracted_data_json
    }

    DocumentRevisions {
        bigint row_seq "UQ Clustered"
        uniqueidentifier revision_id PK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_id FK
        uniqueidentifier document_type_version_id FK
        int revision_number
        varchar revision_kind
        uniqueidentifier source_run_id FK
        uniqueidentifier compare_left_run_id FK
        uniqueidentifier compare_right_run_id FK
        nvarchar data_json
        bit is_valid
    }

    DynamicJsonRecords {
        bigint row_seq "UQ Clustered"
        uniqueidentifier record_id PK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_id UK,FK
        uniqueidentifier document_type_id FK
        uniqueidentifier document_type_version_id FK
        uniqueidentifier approved_revision_id FK
        uniqueidentifier source_run_id FK
        int commit_version
        nvarchar payload_json
    }

    ExcelExportArtifacts {
        bigint row_seq "UQ Clustered"
        uniqueidentifier export_id PK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_id FK
        uniqueidentifier document_type_version_id FK
        uniqueidentifier excel_template_id FK
        uniqueidentifier approved_revision_id FK
        int revision_number
        nvarchar storage_path
    }

    AuditEvents {
        bigint audit_event_id PK
        uniqueidentifier workspace_id FK
        uniqueidentifier document_id FK
        varchar entity_type
        nvarchar entity_id
        varchar event_type
        nvarchar actor_id
        varchar actor_role
        nvarchar payload_json
    }

    IdempotencyRecords {
        uniqueidentifier workspace_id PK,FK
        varchar scope PK
        nvarchar idempotency_key PK
        char request_hash
        smallint response_status_code
        nvarchar response_body_json
        datetime2 expires_at
    }

    Workspaces ||--|| WorkspaceProviderConfigs : has
    Workspaces ||--o{ DocumentTypes : owns
    Workspaces ||--o{ AuditEvents : logs
    Workspaces ||--o{ IdempotencyRecords : scopes

    DocumentTypes ||--o{ DocumentTypeVersions : versions
    DocumentTypes ||--o{ ExcelTemplates : owns
    DocumentTypes ||--o{ Documents : classifies
    DocumentTypeVersions ||--|| OutputDestinationConfigs : configures
    ExcelTemplates ||--o{ OutputDestinationConfigs : bound_to

    DocumentTypeVersions ||--o{ Documents : binds_version
    Documents ||--o{ ProcessingQueueItems : enqueues
    ProcessingQueueItems ||--o| ProcessingQueueItems : retries
    ProcessingQueueItems ||--o| ExtractionRuns : produces
    Documents ||--o{ ExtractionRuns : has_runs
    Documents ||--o{ DocumentRevisions : tracks
    ExtractionRuns ||--o{ DocumentRevisions : sources_or_compares
    Documents ||--o| DynamicJsonRecords : commits_to
    DocumentRevisions ||--o| DynamicJsonRecords : approved_source
    Documents ||--o{ ExcelExportArtifacts : exports
    DocumentRevisions ||--o{ ExcelExportArtifacts : exported_from
    ExcelTemplates ||--o{ ExcelExportArtifacts : rendered_with
    Documents ||--o{ AuditEvents : audited_by
```

*(Utility table `dbo.SchemaMigrations` tracks applied SQL migrations separately.)*

---

## 3. Entity Keys, Composite FKs & Enforced Constraints

| Table | PK & Clustering | Unique Keys | Critical Foreign Keys & CHECK Constraints |
| :--- | :--- | :--- | :--- |
| `Workspaces` | PK CL `(workspace_id)` | UQ `(slug)` | Non-empty `slug`, `name` |
| `WorkspaceProviderConfigs` | PK CL `(workspace_id)` | 1:1 with `Workspaces` | `active_provider IN (...)`, `ISJSON(provider_settings_json)=1`, blocks raw `"apiKey"/"api_key"/"clientSecret"` strings; `ROWVERSION` |
| `DocumentTypes` | PK CL `(document_type_id)` | UQ `(workspace_id, name)` (BR-01); UQ `(workspace_id, document_type_id)` | Back-pointer FK `(document_type_id, current_version_id)` -> `DocumentTypeVersions`; `ROWVERSION` |
| `DocumentTypeVersions` | PK CL `(document_type_version_id)` | UQ `(document_type_id, version_number)`; UQ `(document_type_id, document_type_version_id)` | `ISJSON(schema_json)=1`, `LEN(schema_hash)=64`, `version_number>=1` |
| `ExcelTemplates` | PK CL `(excel_template_id)` | UQ `(document_type_id, version_number)`; UQ `(document_type_id, excel_template_id)` | Composite FK `(workspace_id, document_type_id)` -> `DocumentTypes`; `file_size_bytes BETWEEN 1 AND 10485760` (10 MB, BR-07); `ISJSON(sheets_metadata_json)=1` |
| `OutputDestinationConfigs` | PK CL `(destination_config_id)` | UQ `(document_type_version_id)` | Composite FK `(document_type_id, document_type_version_id)` -> `DocumentTypeVersions`; Composite FK `(document_type_id, excel_template_id)` -> `ExcelTemplates` (blocks cross-DocType template binding); BR-05 (`enable_dynamic_json_db=1 OR enable_excel_export=1`); BR-07 (`enable_excel_export=0 OR excel_template_id IS NOT NULL`) |
| `Documents` | UQ CL `(row_seq)`; PK NC `(document_id)` | UQ `(workspace_id, document_id)` | Composite FKs to `DocumentTypes` & `DocumentTypeVersions`; back-pointer FK `latest_approved_revision_id` enforces `revision_kind='APPROVED'` via persisted column; `file_size_bytes <= 20 MB` (BR-11); `review_status<>'APPROVED' OR latest_approved_revision_id IS NOT NULL`; `ROWVERSION` |
| `ProcessingQueueItems` | UQ CL `(queue_seq)`; PK NC `(job_id)` | Filtered UQ `(queue_lane)` where `LOCAL_CPU & PROCESSING` (BR-12); Filtered UQ `(workspace_id, idempotency_key)` | Composite FK `(workspace_id, document_id)` -> `Documents`; self-FK `parent_job_id`; `CHECK` blocks `LOCAL_CPU + VISION` (BR-09), enforces strict lane routing (BR-12/13), enforces `total_pages <= 5` on `LOCAL_CPU` (BR-11), requires lease fields when `PROCESSING` |
| `ExtractionRuns` | UQ CL `(row_seq)`; PK NC `(run_id)` | UQ `(job_id)`; UQ `(document_id, run_number)`; UQ `(document_id, run_id)` | Composite FK `(workspace_id, document_id)` -> `Documents`; `ISJSON` on `extracted_data_json` & `validation_issues_json`; non-negative durations/tokens |
| `DocumentRevisions` | UQ CL `(row_seq)`; PK NC `(revision_id)` | UQ `(document_id, revision_number)`; UQ `(document_id, revision_id)`; UQ `(document_id, revision_id, revision_kind)` | Composite FKs on `source_run_id`, `compare_left_run_id`, `compare_right_run_id` -> `ExtractionRuns(document_id, run_id)`; BR-16 (`revision_kind<>'APPROVED' OR is_valid=1`); `COMPARE_RESOLVED` requires 2 distinct runs; `ISJSON` checks |
| `DynamicJsonRecords` | UQ CL `(row_seq)`; PK NC `(record_id)` | UQ `(document_id)` | BR-06 enforced physically via persisted `required_revision_kind='APPROVED'` + composite FK `(document_id, approved_revision_id, required_revision_kind)` -> `DocumentRevisions`; `ISJSON(payload_json)=1`; `commit_version>=1` |
| `ExcelExportArtifacts` | UQ CL `(row_seq)`; PK NC `(export_id)` | - | Approved-only revision enforced physically via persisted `required_revision_kind='APPROVED'` + composite FK -> `DocumentRevisions`; `file_size_bytes>=1` |
| `AuditEvents` | PK CL `(audit_event_id BIGINT IDENTITY)` | - | Composite nullable FK `(workspace_id, document_id)` -> `Documents`; `ISJSON(payload_json)=1`; Append-only via `TR_AuditEvents_AppendOnly` (`INSTEAD OF UPDATE, DELETE`) + `DENY UPDATE, DELETE` on `dococr_app_role` |
| `IdempotencyRecords` | PK CL `(workspace_id, scope, idempotency_key)` | - | `ISJSON(response_body_json)=1`, `response_status_code BETWEEN 100 AND 599`, `expires_at > created_at` |

---

## 4. Index Catalog (Filtered & Covering Indexes)

| Index Name | Table | Key Columns & Filter | Query Pattern Served |
| :--- | :--- | :--- | :--- |
| `UX_ProcessingQueueItems_LocalCpu_SingleActive` | `ProcessingQueueItems` | `(queue_lane)` `WHERE queue_lane='LOCAL_CPU' AND status='PROCESSING'` | **Hard BR-12 guard:** max 1 active Local CPU job |
| `UX_ProcessingQueueItems_Workspace_Idempotency` | `ProcessingQueueItems` | `(workspace_id, idempotency_key)` `WHERE idempotency_key IS NOT NULL` | Prevents duplicate job enqueue on retry |
| `IX_ProcessingQueueItems_Claim_Queued` | `ProcessingQueueItems` | `(queue_lane, queue_seq ASC) INCLUDE (...)` `WHERE status='QUEUED'` | O(1) FIFO claim via `UPDLOCK, READPAST, ROWLOCK` |
| `IX_ProcessingQueueItems_LeaseExpiry` | `ProcessingQueueItems` | `(lease_expires_at ASC, job_id) INCLUDE (...)` `WHERE status='PROCESSING'` | 30s crash-recovery reaper (zero scan on completed jobs) |
| `IX_ProcessingQueueItems_Dashboard` | `ProcessingQueueItems` | `(workspace_id, queue_lane, status, queue_seq ASC) INCLUDE (...)` | `GET /jobs` dashboard + FIFO `queuePosition` calculation |
| `IX_ProcessingQueueItems_Document` | `ProcessingQueueItems` | `(document_id, queue_seq DESC) INCLUDE (...)` | Latest job badge on `GET /documents` & detail page |
| `IX_DocumentTypes_Workspace_Status` | `DocumentTypes` | `(workspace_id, status, name ASC) INCLUDE (...)` | `GET /document-types?status=ACTIVE` |
| `IX_Documents_Workspace_ReviewStatus_CreatedAt` | `Documents` | `(workspace_id, review_status, created_at DESC) INCLUDE (...)` | Paginated `GET /documents` filtered by review status |
| `IX_Documents_Workspace_DocType_CreatedAt` | `Documents` | `(workspace_id, document_type_id, created_at DESC) INCLUDE (...)` | Paginated `GET /documents` filtered by DocumentType |
| `IX_DynamicJsonRecords_Workspace_DocType_UpdatedAt` | `DynamicJsonRecords` | `(workspace_id, document_type_id, updated_at DESC) INCLUDE (..., commit_version)` | `GET /dynamic-records` (excludes `payload_json` LOB from index leaf) |
| `IX_ExcelExportArtifacts_Document_CreatedAt` | `ExcelExportArtifacts` | `(document_id, created_at DESC) INCLUDE (export_id, approved_revision_id, ...)` | `GET /documents/{id}/exports` + `isStale` evaluation |
| `IX_AuditEvents_Workspace_Document_EventId` | `AuditEvents` | `(workspace_id, document_id, audit_event_id DESC)` `WHERE document_id IS NOT NULL` | Document-scoped Audit Timeline |
| `IX_AuditEvents_Workspace_EventType_EventId` | `AuditEvents` | `(workspace_id, event_type, audit_event_id DESC)` | Workspace-scoped Audit Timeline & event filter |
| `IX_IdempotencyRecords_ExpiresAt` | `IdempotencyRecords` | `(expires_at ASC)` | Batched 24h TTL cleanup without table scan |

---

## 5. Schema Pushbacks & Refinements over Blueprint 3.2

1. **`OutputDestinationConfigs.document_type_id` added (Additive Column):** Blueprint 3.2 linked `OutputDestinationConfigs` only to `document_type_version_id` and `excel_template_id`, leaving room for a buggy API to bind an Excel Template from Document Type B onto Document Type A. Adding `document_type_id` enables composite FKs `(document_type_id, document_type_version_id)` and `(document_type_id, excel_template_id)` to block cross-type template binding at the DB engine level.
2. **DB-Enforced Approved-Only Invariant (`BR-06` / `BR-07`):** Added persisted computed constant `required_revision_kind = 'APPROVED'` on `DynamicJsonRecords`, `ExcelExportArtifacts`, and `Documents.latest_approved_revision_id` referencing `DocumentRevisions(document_id, revision_id, revision_kind)`. Committing or exporting a `DRAFT` revision or another document's revision is physically impossible.
3. **Cross-Tenant & Cross-Document Composite FKs:** Added composite unique keys `(workspace_id, document_type_id)`, `(workspace_id, document_id)`, `(document_id, run_id)` so child rows (`ProcessingQueueItems`, `ExtractionRuns`, `DocumentRevisions`, `DynamicJsonRecords`, `AuditEvents`) cannot cross workspace or document boundaries.
4. **DB-Enforced Provider Capability & Lane Invariants (`BR-09`, `BR-11`, `BR-12`):** Added `CHECK` constraints on `ProcessingQueueItems` rejecting `LOCAL_CPU + VISION`, mismatched `provider_type <-> queue_lane`, and `LOCAL_CPU` jobs with `total_pages > 5` as a third safety layer beneath API and Worker gates.
5. **Append-Heavy Clustered Key (`row_seq`) vs `.NET 10` UUIDv7:** Because SQL Server compares `UNIQUEIDENTIFIER` bytes 10-15 first, `.NET 10 Guid.CreateVersion7()` still causes clustered B-tree fragmentation. Using `UNIQUE CLUSTERED (row_seq BIGINT IDENTITY)` + `PRIMARY KEY NONCLUSTERED (<uuid>)` preserves exact API UUID contracts while keeping buffer pool usage minimal under the 1,536 MB RAM ceiling.
