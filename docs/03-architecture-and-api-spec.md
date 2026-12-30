# System Architecture & API Specification: Customizable Document OCR Platform (MVP)

> **Owner:** Blueprint (Principal System Analyst - Phase 2.1)
> **Status:** Implementation-Ready Specification (Handoff to Strata 2.2, Bastion 2.4, Phase 3 Build)
> **Source Baseline:**
> - `01-prd.md` `[verified: PRD]`
> - `02-local-ai-benchmark.md` `[verified: Benchmark]`
> **Claim Labels:** `[verified: PRD]`, `[verified: Benchmark]`, `[specified]` (การตัดสินใจเชิงสถาปัตยกรรม), `[assumption]` (สมมติฐานที่ต้องยืนยันหากเปลี่ยนบริบท)

---

## 1. Architectural Principles & Key Decisions (Subtract Before Adding)

1. **Modular Monolith แทน Microservices `[specified]`:** รวม Business API, Queue Scheduler, Provider Orchestrator, Validation Engine, Compare Engine และ Excel Export Engine ไว้ใน `.NET 10` process เดียว แยกเฉพาะ Process ที่จำเป็นตามข้อจำกัด runtime (Python `openthaiocr` worker, `llama-server`, Docker SQL Server, Next.js UI) เพื่อคุม RAM <= 16 GB และตัด overhead ของ message broker ภายนอก (ไม่ใช้ Redis / RabbitMQ)
2. **SQL Server เป็น Transactional Queue เดียว `[specified]`:** ใช้ตาราง `ProcessingQueueItems` ใน SQL Server เป็นคิวพร้อม lease/heartbeat และ Filtered Unique Index บังคับ Single-Queue Local CPU ที่ระดับฐานข้อมูลโดยตรง
3. **ห้ามเก็บ Binary Blobs ใน SQL Server `[specified]`:** SQL Server ถูกจำกัด `max server memory <= 1,536-2,048 MB` `[verified: Benchmark]` ไฟล์อัปโหลด (<= 20 MB), Excel Template (<= 10 MB) และไฟล์ Export `.xlsx` ทั้งหมดต้องเก็บบน Local Filesystem นอก webroot และเก็บเฉพาะ path + SHA-256 + metadata ใน SQL Server
4. **แยก Document Review State ออกจาก Job Execution State `[specified]`:** การสั่ง Re-run โมเดลที่สองเพื่อทำ Cross-Run Compare ต้องไม่ทำลายสถานะ `APPROVED` หรือ `NEEDS_REVIEW` ของเอกสารเดิมหากรันใหม่ล้มเหลวหรือถูกยกเลิก
5. **Next.js เชื่อมต่อ `.NET 10` API โดยตรงผ่าน CORS Allowlist `[specified]`:** ไม่ทำ BFF proxy ซ้อนใน Node.js สำหรับอัปโหลดไฟล์ 20 MB และ SSE stream เพื่อลด double-buffering และ timeout chain บน localhost
6. **Managed On-Demand Lifecycle สำหรับ `llama-server` `[specified]`:** `llama-server` ไม่มี `keep_alive` อัตโนมัติแบบ Ollama ดังนั้น `.NET 10` ต้องคุมการ start-on-demand และ idle-unload (default 60s) เพื่อคืน RAM `~3.4 GB` ระหว่างช่วงว่าง `[verified: Benchmark]`

---

## 2. System Architecture, Data Flow & Storage Boundaries

### 2.1 Component & Network Topology (Local MVP)

```mermaid
flowchart LR
    subgraph Browser["Client Browser"]
        UI["Next.js Web UI (App Router / TS / shadcn/ui)\nhttp://127.0.0.1:3000"]
    end

    subgraph DotNet[".NET 10 Modular Monolith (http://127.0.0.1:5000)"]
        API["REST API + SSE Stream\n(MvpActorContext + Policy Authz)"]
        SVC["Domain Services\n(Schema, Validation, Compare, Excel/ClosedXML)"]
        Q_LOCAL["LocalCpuQueueWorker\n(Single-Queue FIFO, concurrency=1)"]
        Q_FDRY["FoundryQueueWorker\n(Independent Lane, concurrency=2)"]
        PROV["IDocumentExtractionProvider\n(Capability Guard + Router)"]
        SUP["LocalLlmLifecycleManager\n(On-Demand Start / 60s Idle Stop)"]
    end

    subgraph LocalAI["Local AI Workers (Host Process)"]
        OCR["openthaiocr 2.2.1 HTTP Worker\nOpenVINO threads=4 + pypdfium2\nhttp://127.0.0.1:8001"]
        LLM["llama-server (portable)\nqwen2.5-3b Q4_K_M, -np 1 -c 4096 -t 4\nhttp://127.0.0.1:8080/v1"]
    end

    subgraph External["External / Mock Provider"]
        MOCK["MockFoundryProvider\n(In-Process Deterministic + Chaos Knobs)"]
        AZ["Azure AI Foundry Adapter\n(Phase 2+ Plug-in via Env Secret)"]
    end

    subgraph Storage["Persistence Layer"]
        SQL[("SQL Server (Docker)\n127.0.0.1:1433\nmax server memory <= 1536 MB")]
        FS[("Local File Storage\nSTORAGE_ROOT (Non-Webroot)\nDocuments / Templates / Exports")]
    end

    UI -->|"REST JSON / Multipart <=20MB\nSSE via fetch() stream"| API
    API --> SVC
    SVC --> SQL
    SVC --> FS
    Q_LOCAL --> SQL
    Q_FDRY --> SQL
    Q_LOCAL --> PROV
    Q_FDRY --> PROV
    PROV -->|"Stage 1: POST /ocr/page (30s/pg)"| OCR
    PROV -->|"Stage 2: /tokenize + /v1/chat/completions"| LLM
    SUP -.->|"Spawn / Health / Idle Kill"| LLM
    PROV --> MOCK
    PROV -.->|"Future Swap"| AZ
```

### 2.2 Port & Process Inventory

| Component | Runtime | Bind Address / Port | Memory Budget | Source |
| :--- | :--- | :--- | :--- | :--- |
| Web UI | Next.js (Node.js 24) | `127.0.0.1:3000` | ~250-400 MB | `[verified: Benchmark]` / `[specified]` |
| Core API & Workers | `.NET 10` (C#) | `127.0.0.1:5000` | ~150-250 MB | `[specified]` |
| Database | SQL Server (Docker) | `127.0.0.1:1433` | `max server memory = 1,536 MB` (Docker cap `2,048 MB`) | `[verified: Benchmark]` / `[specified]` |
| Local OCR Worker | Python 3.12 + FastAPI + `openthaiocr 2.2.1` (OpenVINO `threads=4`) + `pypdfium2` | `127.0.0.1:8001` | ~115 MB idle / `431 MB` peak | `[verified: Benchmark]` / `[specified]` |
| Local LLM Server | Portable `llama-server` (`qwen2.5-3b-instruct-q4_k_m.gguf`) | `127.0.0.1:8080` | `0 MB` unloaded / `3,396 MB` peak | `[verified: Benchmark]` |

> **RAM 16 GB Guardrail `[verified: Benchmark]`:** เครื่องจริงมี Free RAM `4.51-5.90 GB` ก่อนรัน Docker/App จึงบังคับให้ Stage 1 (OCR) จบและคืนแรมกลับ ~115 MB ก่อนเริ่ม Stage 2 (`llama-server` ~3.4 GB) และให้ `LocalLlmLifecycleManager` ปิด `llama-server` หลังว่าง 60 วินาที พร้อมล็อก SQL Server ที่ `1,536 MB`

### 2.3 Storage Boundaries & File Path Convention `[specified]`

ทุกไฟล์เก็บบน `STORAGE_ROOT` (เช่น `C:\Users\PC\OpenBot\Shared\doc-ocr\runtime-storage` หรือ env `STORAGE_ROOT`) นอก webroot เสมอ ห้ามใช้ชื่อไฟล์จากผู้ใช้มาประกอบ path ตรงๆ เพื่อกัน Path Traversal:

- **Original Documents (Immutable):** `{STORAGE_ROOT}/workspaces/{workspaceId}/documents/{documentId}/original.{ext}`
- **Excel Templates (Immutable per version):** `{STORAGE_ROOT}/workspaces/{workspaceId}/templates/{templateId}/v{versionNumber}.xlsx`
- **Excel Export Artifacts (Immutable per export):** `{STORAGE_ROOT}/workspaces/{workspaceId}/exports/{exportId}.xlsx`

---

## 3. Domain Model, Conceptual Entities & State Invariants (Handoff Input for Strata 2.2)

### 3.1 Conceptual ERD (Mermaid)

```mermaid
erDiagram
    Workspaces ||--|| WorkspaceProviderConfigs : has
    Workspaces ||--o{ DocumentTypes : owns
    Workspaces ||--o{ Documents : owns
    Workspaces ||--o{ AuditEvents : logs

    DocumentTypes ||--o{ DocumentTypeVersions : versions
    DocumentTypes ||--o{ ExcelTemplates : owns
    DocumentTypeVersions ||--|| OutputDestinationConfigs : configures
    ExcelTemplates ||--o{ OutputDestinationConfigs : bound_to

    DocumentTypeVersions ||--o{ Documents : typed_by
    Documents ||--o{ ProcessingQueueItems : enqueues
    ProcessingQueueItems ||--o| ExtractionRuns : produces
    Documents ||--o{ ExtractionRuns : has_runs
    Documents ||--o{ DocumentRevisions : tracks
    Documents ||--o| DynamicJsonRecords : commits_to
    Documents ||--o{ ExcelExportArtifacts : exports
    DocumentRevisions ||--o{ ExcelExportArtifacts : generated_from
    DocumentRevisions ||--o| DynamicJsonRecords : latest_committed
```

### 3.2 Entity Definitions, Keys & Invariants

| Entity | Primary Key & Unique Keys | Core Columns / Contracts | Mandatory Invariants (Illegal States Unrepresentable) |
| :--- | :--- | :--- | :--- |
| `Workspaces` | PK `workspace_id (UUID)`; UQ `slug` | `name`, `is_active`, `created_at` | ต้องมีอย่างน้อย 1 seeded workspace ใน MVP (`default-workspace`) |
| `WorkspaceProviderConfigs` | PK/FK `workspace_id` | `active_provider` (`LOCAL_CPU` / `MOCK_FOUNDRY` / `AZURE_AI_FOUNDRY`), `ocr_model`, `llm_model`, `vision_model`, `provider_settings_json` (non-secret เท่านั้น), `secret_ref`, `row_version` | ห้ามเก็บ API Key/Secret ลงตารางนี้; ใช้ `row_version` กัน lost update |
| `DocumentTypes` | PK `document_type_id`; UQ `(workspace_id, name)` | `name`, `description`, `default_processing_mode` (`OCR` / `VISION`), `status` (`ACTIVE` / `ARCHIVED`), `current_version_id`, `row_version` | **BR-01:** ชื่อห้ามซ้ำใน Workspace; **BR-04:** ห้าม Hard Delete หากมี Document อ้างอิง ให้ `ARCHIVED` แทน |
| `DocumentTypeVersions` | PK `document_type_version_id`; UQ `(document_type_id, version_number)` | `version_number (INT)`, `schema_json`, `schema_hash (SHA-256)`, `created_by_actor`, `created_at` | **Immutable:** ห้ามแก้ `schema_json` แถวเดิม; แก้ schema ต้อง insert `version_number + 1` |
| `ExcelTemplates` | PK `excel_template_id`; UQ `(document_type_id, version_number)` | `workspace_id`, `file_name`, `storage_path`, `file_size_bytes (<= 10MB)`, `sha256`, `sheets_metadata_json` (รายชื่อ sheet + พิกัด formula cells), `uploaded_at` | Immutable ต่อ version; `file_size_bytes BETWEEN 1 AND 10485760` |
| `OutputDestinationConfigs` | PK `destination_config_id`; UQ `document_type_version_id` | `enable_dynamic_json_db (BIT)`, `enable_excel_export (BIT)`, `excel_template_id (nullable FK)`, `excel_mapping_json` | **BR-05:** `CHECK (enable_dynamic_json_db = 1 OR enable_excel_export = 1)`; **BR-07:** `CHECK (enable_excel_export = 0 OR excel_template_id IS NOT NULL)` |
| `Documents` | PK `document_id` | `workspace_id`, `document_type_id`, `document_type_version_id`, `original_file_name`, `content_type`, `file_size_bytes (<= 20MB)`, `sha256`, `page_count (>=1)`, `storage_path`, `review_status` (`PENDING_EXTRACTION` / `NEEDS_REVIEW` / `APPROVED`), `current_revision_id`, `latest_approved_revision_id`, `row_version`, `created_by_actor`, `created_at`, `updated_at` | ผูกติด `document_type_version_id` ตลอดชีพ (BR-04); `file_size_bytes BETWEEN 1 AND 20971520` |
| `ProcessingQueueItems` | PK `job_id`; UQ `queue_seq (BIGINT IDENTITY)` | `workspace_id`, `document_id`, `queue_lane` (`LOCAL_CPU` / `FOUNDRY`), `provider_type`, `processing_mode`, `model_snapshot_json`, `status` (`QUEUED` / `PROCESSING` / `COMPLETED` / `FAILED` / `CANCELLED`), `cancel_requested (BIT)`, `progress_stage`, `current_page`, `total_pages`, `lease_owner`, `lease_expires_at`, `error_code`, `error_message`, `attempt_number`, `parent_job_id`, `idempotency_key`, `requested_by_actor`, `requested_by_role`, `enqueued_at`, `started_at`, `completed_at` | **Single-Queue Invariant (BR-12):** Filtered Unique Index บน `(queue_lane) WHERE queue_lane = 'LOCAL_CPU' AND status = 'PROCESSING'`; UQ `(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL` |
| `ExtractionRuns` | PK `run_id`; UQ `job_id`; UQ `(document_id, run_number)` | `workspace_id`, `document_id`, `document_type_version_id`, `run_number`, `provider_type`, `processing_mode`, `ocr_model`, `llm_or_vision_model`, `run_status` (`EXTRACTED` / `PARSE_ERROR`), `raw_ocr_text`, `raw_model_output`, `extracted_data_json`, `parse_error_message`, `validation_issues_json`, `ocr_duration_ms`, `llm_duration_ms`, `total_duration_ms`, `prompt_tokens`, `completion_tokens`, `created_at` | **Immutable:** เก็บครบทุกรัน ห้ามเขียนทับรันเดิม (BR-15); แยก `PARSE_ERROR` แต่ไม่ทิ้ง `raw_model_output` |
| `DocumentRevisions` | PK `revision_id`; UQ `(document_id, revision_number)` | `workspace_id`, `document_id`, `document_type_version_id`, `revision_number`, `revision_kind` (`DRAFT` / `COMPARE_RESOLVED` / `APPROVED`), `source_run_id`, `compare_left_run_id`, `compare_right_run_id`, `field_provenance_json`, `data_json`, `is_valid (BIT)`, `validation_errors_json`, `created_by_actor`, `created_by_role`, `created_at` | **BR-16:** `CHECK (revision_kind <> 'APPROVED' OR is_valid = 1)` ห้ามมี Approved revision ที่ไม่ผ่าน validation |
| `DynamicJsonRecords` | PK `record_id`; UQ `document_id` | `workspace_id`, `document_id`, `document_type_id`, `document_type_version_id`, `approved_revision_id`, `source_run_id`, `commit_version (INT >= 1)`, `payload_json`, `committed_by_actor`, `committed_at`, `updated_at` | **BR-06:** บันทึกได้เฉพาะจาก `APPROVED` revision; 1 current record/document โดยอัปเดต `commit_version + 1` เมื่อแก้และ approve ใหม่ (ประวัติเดิมอยู่ครบใน `DocumentRevisions` + `AuditEvents`) |
| `ExcelExportArtifacts` | PK `export_id` | `workspace_id`, `document_id`, `document_type_version_id`, `excel_template_id`, `approved_revision_id`, `revision_number`, `file_name`, `storage_path`, `file_size_bytes`, `sha256`, `created_by_actor`, `created_at` | Immutable; สถานะ `is_stale` คำนวณจาก `approved_revision_id <> Documents.latest_approved_revision_id` |
| `AuditEvents` | PK `audit_event_id (BIGINT IDENTITY)` | `workspace_id`, `document_id (nullable)`, `entity_type`, `entity_id`, `event_type`, `actor_id`, `actor_role`, `correlation_id`, `payload_json`, `created_at` | **BR-17 Append-Only:** DB role มีสิทธิ์แค่ `INSERT, SELECT` ห้าม `UPDATE/DELETE` |
| `IdempotencyRecords` | PK `(workspace_id, scope, idempotency_key)` | `request_hash (SHA-256)`, `response_status_code`, `response_body_json`, `created_at`, `expires_at` | ใช้กับ mutating commands ที่เสี่ยงซ้ำ (upload, run, approve, commit-db, export); หาก key เดิมแต่ `request_hash` ต่างกันคืน `409 Conflict` |

### 3.3 Canonical Field Schema Contract (`DocumentTypeVersions.schema_json`) `[specified]`

```json
{
  "schemaVersion": 1,
  "fields": [
    {
      "fieldKey": "invoice_no",
      "label": "เลขที่ใบกำกับภาษี",
      "dataType": "string",
      "required": true,
      "description": "รหัสเอกสารมุมขวาบน"
    },
    {
      "fieldKey": "issue_date",
      "label": "วันที่ออกเอกสาร",
      "dataType": "date",
      "required": true,
      "formatHint": "YYYY-MM-DD"
    },
    {
      "fieldKey": "grand_total",
      "label": "ยอดรวมสุทธิ",
      "dataType": "number",
      "required": true
    },
    {
      "fieldKey": "is_vat_included",
      "label": "รวม VAT แล้ว",
      "dataType": "boolean",
      "required": false
    },
    {
      "fieldKey": "line_items",
      "label": "รายการสินค้า",
      "dataType": "line_items",
      "required": false,
      "itemFields": [
        { "fieldKey": "description", "label": "รายละเอียด", "dataType": "string", "required": true },
        { "fieldKey": "quantity", "label": "จำนวน", "dataType": "number", "required": true },
        { "fieldKey": "unit_price", "label": "ราคาต่อหน่วย", "dataType": "number", "required": true },
        { "fieldKey": "amount", "label": "จำนวนเงิน", "dataType": "number", "required": true }
      ]
    }
  ]
}
```

- **Schema Validation Rules (BR-03):** `fieldKey` ต้องตรง pattern `^[a-z][a-z0-9_]{0,63}$`, ห้ามซ้ำในระดับเดียวกัน, `line_items` อนุญาตซ้อนได้ 1 ระดับเท่านั้น (ไม่รองรับ nested `line_items` ซ้อนใน `line_items` เพื่อคุมความซับซ้อนของ Excel Row-Repeat และ `qwen2.5:3b` JSON accuracy).

### 3.4 Decoupled State Machines (Job vs Document Review)

```mermaid
stateDiagram-v2
    state "ProcessingQueueItem (Job State)" as JOB {
        [*] --> QUEUED
        QUEUED --> CANCELLED : Cancel (immediate)
        QUEUED --> PROCESSING : Worker claims lease
        PROCESSING --> COMPLETED : Extracted or Parse Warning (Run stored)
        PROCESSING --> FAILED : Timeout / Provider Error / Crash Recovery
        PROCESSING --> CANCELLED : Best-effort cancel acknowledged
    }

    state "Document (Review State)" as DOC {
        [*] --> PENDING_EXTRACTION
        PENDING_EXTRACTION --> NEEDS_REVIEW : First ExtractionRun completed
        NEEDS_REVIEW --> NEEDS_REVIEW : Save Draft / Compare Resolved / Re-run
        NEEDS_REVIEW --> APPROVED : Validation Passed (BR-16)
        APPROVED --> NEEDS_REVIEW : Re-edit Draft or Promote New Run (latest_approved_revision_id preserved)
        APPROVED --> APPROVED : Commit DB / Export Excel / Re-run (without promoting)
    }
```

---

## 4. Provider Abstraction Contract & Pipelines

### 4.1 Core C# Interface Specification (Contract Only) `[specified]`

```csharp
public enum ProviderType { LOCAL_CPU, MOCK_FOUNDRY, AZURE_AI_FOUNDRY }
public enum ProcessingMode { OCR, VISION }
public enum QueueLane { LOCAL_CPU, FOUNDRY }

public sealed record ProviderCapabilities(
    ProviderType ProviderType,
    QueueLane QueueLane,
    bool SupportsOcrMode,
    bool SupportsVisionMode,
    int? MaxPagesPerDocument,
    bool RequiresLocalLlmLifecycle);

public interface IDocumentExtractionProvider
{
    ProviderCapabilities Capabilities { get; }
    Task<ProviderHealthResult> CheckHealthAsync(WorkspaceProviderConfig config, CancellationToken ct);
    Task<ExtractionExecutionResult> ExecuteAsync(
        ExtractionExecutionRequest request,
        IProgress<ExtractionProgressEvent> progress,
        CancellationToken ct);
}
```

### 4.2 Capability Matrix & Hard Capability Guard (BR-08, BR-09, BR-11)

| Provider | Queue Lane | `OCR` Mode | `VISION` Mode | Max Pages / File | MVP Status |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `LOCAL_CPU` | `LOCAL_CPU` (FIFO `concurrency=1`) | รองรับ (`openthaiocr 2.2.1` -> `qwen2.5:3b`) | **ไม่อนุญาต** (`422 PROVIDER_MODE_UNSUPPORTED`) | `5` หน้า `[verified: PRD]` | Active in MVP |
| `MOCK_FOUNDRY` | `FOUNDRY` (Independent `concurrency=2`) | รองรับ (Mock OCR+JSON) | รองรับ (Mock Vision+JSON) | `50` หน้า `[specified]` | Active in MVP |
| `AZURE_AI_FOUNDRY` | `FOUNDRY` (Independent `concurrency=2..4`) | รองรับ (Text + Structured Outputs) | รองรับ (Multimodal Image + Structured Outputs) | `50` หน้า `[specified]` | Plug-in Ready (Phase 2+) |

**2-Layer Capability Guard:**
1. **API Enqueue Gate:** ตรวจทันทีตอน `POST /documents` และ `POST /documents/{id}/runs`:
   - ถ้า `provider == LOCAL_CPU && mode == VISION` -> คืน `422 Unprocessable Entity` (`errorCode: PROVIDER_MODE_UNSUPPORTED`)
   - ถ้า `provider == LOCAL_CPU && pageCount > 5` -> คืน `422 Unprocessable Entity` (`errorCode: LOCAL_CPU_PAGE_LIMIT_EXCEEDED`)
2. **Worker Pre-Flight Gate:** ตรวจซ้ำก่อนรันจริงเพื่อกัน config drift หรือ database tampering

### 4.3 Local CPU 2-Stage Pipeline (`LocalCpuExtractionProvider`)

```mermaid
sequenceDiagram
    participant W as LocalCpuQueueWorker
    participant OCR as openthaiocr 2.2.1 (:8001)
    participant SUP as LocalLlmLifecycleManager
    participant LLM as llama-server (:8080)
    participant DB as SQL Server

    W->>DB: Claim 1 QUEUED LOCAL_CPU job (lease 60s)
    loop For page = 1..pageCount
        W->>W: Check cancel_requested
        W->>OCR: POST /ocr/page (multipart file + page_index + dpi=200, timeout 30s)
        OCR-->>W: { text, confidence, duration_ms }
        W->>DB: Update progress (OCR_RUNNING, page/total) + Emit SSE
    end
    Note over OCR: OCR returns to ~115 MB idle RAM
    W->>SUP: EnsureRunningAsync() (starts llama-server if stopped, waits /health <= 20s)
    SUP->>LLM: Spawn / Verify /health
    W->>LLM: POST /tokenize (check prompt + ocrText <= 3,200 tok budget)
    alt Exceeds num_ctx=4096 safe budget
        W->>DB: Store ExtractionRun (status=PARSE_ERROR, raw_ocr_text preserved, code=CONTEXT_BUDGET_EXCEEDED)
    else Within budget
        W->>LLM: POST /v1/chat/completions (temp=0, max_tokens=768, json_object, timeout min(180s*pages, jobCap))
        LLM-->>W: JSON string + token usage
        W->>W: Strict Schema Parse & Type Check
        W->>DB: Insert ExtractionRun (EXTRACTED or PARSE_ERROR) + Complete Job + AuditEvent
    end
    W->>SUP: ReleaseLease() -> starts 60s idle timer (kills llama-server if queue empty)
```

**Local OCR HTTP Worker Contract (`http://127.0.0.1:8001`) `[specified]`:**
- `GET /health` -> `200 OK`: `{ "status": "ok", "engine": "openthaiocr", "version": "2.2.1", "backend": "openvino", "threads": 4 }`
- `POST /ocr/page` (`multipart/form-data`: `file`, `page_index` 1-based, `dpi=200`) -> `200 OK`: `{ "pageIndex": 1, "text": "...", "lineCount": 42, "durationMs": 2060 }`
- **PDF Page Counting on Upload:** `.NET 10` ใช้ managed library **`PdfPig`** (Apache-2.0, zero native dependency) นับจำนวนหน้าทันทีตอน Upload เพื่อให้ upload ทำงานได้แม้ Python OCR Worker ยังไม่ได้เปิด (เช่นตอนใช้ `Mock Foundry`)

**`llama-server` Token Budget & Prompt Contract (`num_ctx = 4096`) `[verified: Benchmark]` / `[specified]`:**
- Reserve `max_tokens = 768` (configurable `512..768`) + compact system/schema prompt `~500-700 tokens` -> เหลือ input OCR budget ปลอดภัย **`<= 2,600 tokens`**
- ต้องเรียก `POST /tokenize` ของ `llama-server` ก่อนยิง inference เสมอ ห้ามปล่อยให้ `llama-server` ตัดข้อความเงียบๆ หรือล้มกลางทาง
- หากเกิน budget: ไม่ทิ้งผล OCR ให้บันทึก `ExtractionRun` ด้วย `run_status = PARSE_ERROR`, เก็บ `raw_ocr_text` ครบทุกหน้า, `parse_error_message = "CONTEXT_BUDGET_EXCEEDED: ..."` เพื่อให้ Operator อ่านข้อความ OCR ในหน้า Review หรือสั่ง Re-run ผ่าน Foundry ได้

### 4.4 Mock Foundry Provider (`MockFoundryExtractionProvider`) `[specified]`

- อ่าน `DocumentTypeVersion.schema_json` เพื่อสร้าง JSON ครบทุกฟิลด์ (`string`, `number`, `date`, `boolean`, `line_items[]`) โดยใช้ deterministic seed `(documentId, processingMode, runNumber)` และจงใจสร้างค่าต่างเล็กน้อยระหว่าง `LOCAL_CPU` / `MOCK_FOUNDRY (OCR)` / `MOCK_FOUNDRY (VISION)` เพื่อให้ทดสอบ Compare Mode B ได้จริง (BR-10)
- รองรับ Configuration / Per-run Test Knobs:
  - `mockLatencyMs` (default `1500`, range `0..30000`)
  - `mockScenario`: `SUCCESS` (default), `MISSING_REQUIRED`, `PARSE_ERROR`, `TIMEOUT`, `PROVIDER_UNAVAILABLE`

### 4.5 Future Azure AI Foundry / Microsoft Foundry Plug-in Path `[specified]`

- Implement `AzureFoundryExtractionProvider : IDocumentExtractionProvider` ลงทะเบียนใน DI container
- อ่านค่า endpoint/deployment จาก `WorkspaceProviderConfig` (`provider_settings_json`: `endpoint`, `apiVersion`, `ocrDeployment`, `visionDeployment`) และอ่าน API Key จาก `IConfiguration[config.SecretRef]` (Environment Variable / User Secrets / Azure Key Vault) เท่านั้น
- `OCR` mode ส่ง OCR text (หรือ Azure Document Intelligence/Foundry text) + `response_format: { type: "json_schema" }`; `VISION` mode ส่งภาพหน้าเอกสาร (rendered PNG 150-200 DPI base64) เป็น multimodal `image_url` content parts
- **Zero Impact Guarantee:** UI, Queue, Compare, Revision, Dynamic JSON DB, Excel Export และ Audit Trail ไม่ต้องแก้โค้ดแม้แต่บรรทัดเดียวเมื่อสลับจาก `MOCK_FOUNDRY` เป็น `AZURE_AI_FOUNDRY`

---

## 5. Queue, Concurrency, Timeout, Cancel, Retry & Crash-Recovery Design

### 5.1 Dual-Lane Async Queue Architecture

| Lane | Worker Service | Concurrency | Ordering | Queue Position Display |
| :--- | :--- | :---: | :--- | :--- |
| `LOCAL_CPU` | `LocalCpuQueueWorker` | **1** (Strict Single-Queue) | Strict FIFO (`ORDER BY queue_seq ASC`) | คำนวณแบบ deterministic: `1 + COUNT(QUEUED items where queue_seq < item.queue_seq)` |
| `FOUNDRY` | `FoundryQueueWorker` | **2** (Configurable `1..4`) | FIFO (`ORDER BY queue_seq ASC`) | แยกคิวอิสระจาก Local CPU (BR-13) |

### 5.2 Timeout Policy Matrix `[verified: PRD]` / `[verified: Benchmark]`

| Scope | Timeout Value | Action on Breach |
| :--- | :--- | :--- |
| OCR per page (`:8001/ocr/page`) | `30s` / page | Abort HTTP call -> Job `FAILED` (`OCR_TIMEOUT`), คืน slot ทันที |
| `llama-server` cold boot `/health` | `20s` | Kill spawned process -> Job `FAILED` (`LLM_BOOT_TIMEOUT`) |
| LLM JSON call (`:8080/v1/chat/completions`) | `180s` / page (capped by Job Hard Cap) | Abort HTTP call -> Job `FAILED` (`LLM_TIMEOUT`), คืน slot ทันที |
| Local CPU Job Hard Cap (1 page) | `240s` | Cancel composite CTS -> Job `FAILED` (`JOB_TIMEOUT`) |
| Local CPU Job Hard Cap (2-3 pages) | `300s` (configurable up to `600s`) | Cancel composite CTS -> Job `FAILED` (`JOB_TIMEOUT`) |
| Local CPU Job Hard Cap (4-5 pages) | `600s` | Cancel composite CTS -> Job `FAILED` (`JOB_TIMEOUT`) |
| Mock / Azure Foundry Job Cap | `120s` (configurable) | Abort HTTP call -> Job `FAILED` (`PROVIDER_TIMEOUT`) |

### 5.3 Cancellation, Retry & Crash-Recovery Mechanics `[specified]`

1. **Cancel `QUEUED`:** Atomic SQL `UPDATE ProcessingQueueItems SET status = 'CANCELLED', completed_at = SYSUTCDATETIME() WHERE job_id = @id AND status = 'QUEUED'` -> คืน `200 OK` ทันที, log `job_cancelled`, emit SSE `queue.positions_updated`
2. **Cancel `PROCESSING` (Best-Effort):** ตั้ง `cancel_requested = 1` ใน DB + เรียก `ActiveJobRegistry.TryCancel(jobId)` เพื่อยิง `CancellationToken` หยุด HTTP request ไปยัง OCR/LLM Worker -> worker จับ `OperationCanceledException`, อัปเดต `status = 'CANCELLED'`, log `job_cancelled`, และปล่อย slot คิวทันที (ห้ามเขียน `ExtractionRun` ครึ่งๆ กลางๆ)
3. **Retry:** ห้าม mutate แถวงานที่ `FAILED`/`CANCELLED` เดิม ให้สร้าง `ProcessingQueueItem` แถวใหม่ (`attempt_number = prev + 1`, `parent_job_id = prev.job_id`) โดยยอมให้ผู้ใช้อัปเดต `providerType`/`processingMode` ตอน Retry ได้ (BR-13)
4. **Crash Recovery (Lease & Heartbeat):**
   - Worker ตั้ง `lease_owner = "{machineName}:{processId}"`, `lease_expires_at = NOW + 60s` และต่ออายุทุก `20s` ระหว่างทำงาน
   - เมื่อ `.NET 10` เปิดเครื่องใหม่ (และใน background reaper ทุก `30s`) งาน `PROCESSING` ที่ `lease_expires_at < NOW` จะถูกเปลี่ยนเป็น `FAILED` (`error_code = WORKER_CRASH_RECOVERED`) แทนการ auto-retry อัตโนมัติ เพื่อป้องกัน crash-loop OOM บนเครื่อง Local CPU และคืนคิวให้ทำงานต่อได้ทันที

---

## 6. Complete `.NET 10` REST & SSE API Specification

### 6.1 Global Conventions, MVP Auth Headers & ProblemDetails

**Base URL:** `http://127.0.0.1:5000/api/v1`

**Standard Request Headers:**
- `X-Workspace-Id`: UUID ของ Workspace ปัจจุบัน (บังคับทุก endpoint ยกเว้น `/health` และ `/workspaces`)
- `X-Actor-Role`: `WORKSPACE_ADMIN` | `OPERATOR` | `VIEWER` (MVP Workspace/Role Switcher `[verified: PRD]`; บังคับตรวจสิทธิ์จริงที่ `.NET` Authorization Policy Filter)
- `X-Actor-Id`: ตัวระบุผู้ใช้งานจำลอง เช่น `admin-1`, `operator-1`, `viewer-1` (ใช้ลง Audit Trail และตรวจสิทธิ์ Cancel งานตนเองของ Operator)
- `Idempotency-Key`: string <= 128 chars (บังคับแนะนำบน POST ที่สร้างงาน/อนุมัติ/commit/export)
- `X-Correlation-Id`: UUID (optional; ระบบสร้างให้และ echo กลับใน response header)

> **Auth Swap Boundary `[specified]`:** แยกการอ่าน header ทั้งหมดไว้ใน `IMvpActorContextResolver` จุดเดียว เมื่อเปลี่ยนเป็น JWT/OIDC จริงในเฟสถัดไป แก้เฉพาะ middleware เดียวโดยไม่กระทบ Controller/Service และใน MVP ต้อง bind Kestrel ที่ `127.0.0.1` เท่านั้น

**Standard Error Shape (RFC 9457 `application/problem+json`):**

```json
{
  "type": "https://doc-ocr.local/errors/provider-mode-unsupported",
  "title": "Processing mode is not supported by selected provider",
  "status": 422,
  "detail": "Provider LOCAL_CPU does not support VISION mode. Switch workspace or run provider to MOCK_FOUNDRY, or choose OCR mode.",
  "instance": "/api/v1/documents/9c2e.../runs",
  "errorCode": "PROVIDER_MODE_UNSUPPORTED",
  "correlationId": "f19a3c42-...",
  "errors": {
    "processingMode": ["VISION is not supported by LOCAL_CPU"]
  }
}
```

**Canonical Error Codes:** `VALIDATION_FAILED` (400/422), `FORBIDDEN_ROLE` (403), `RESOURCE_NOT_FOUND` (404), `CONFLICT_DUPLICATE_NAME` (409), `CONCURRENCY_CONFLICT` (409), `IDEMPOTENCY_KEY_CONFLICT` (409), `FILE_TOO_LARGE` (413), `UNSUPPORTED_MEDIA_TYPE` (415), `PROVIDER_MODE_UNSUPPORTED` (422), `LOCAL_CPU_PAGE_LIMIT_EXCEEDED` (422), `DOCUMENT_TYPE_IN_USE` (409), `EXCEL_MAPPING_INVALID` (422), `EXCEL_FORMULA_CELL_PROTECTED` (422), `APPROVAL_VALIDATION_FAILED` (422), `DESTINATION_NOT_ENABLED` (422), `DOCUMENT_NOT_APPROVED` (409), `JOB_NOT_CANCELLABLE` (409).

### 6.2 Endpoint Inventory & Permissions

#### A. Health & Workspace Provider Config

| Method & Route | Allowed Roles | Purpose & Key DTOs / Status Codes |
| :--- | :--- | :--- |
| `GET /health` | All | `200`: `{ status, db: { ok }, localOcr: { ok, version }, localLlm: { state: "STOPPED"|"RUNNING", model } }` |
| `GET /workspaces` | All | `200`: list workspaces (`workspaceId`, `slug`, `name`) |
| `POST /workspaces` | `WORKSPACE_ADMIN` | Req: `{ slug, name }` -> `201 Created` |
| `GET /workspaces/{workspaceId}/provider-config` | All | `200`: `{ activeProvider, ocrModel, llmModel, visionModel, capabilities, settings, hasSecretConfigured, rowVersion }` (ไม่คืนค่า secret) |
| `PUT /workspaces/{workspaceId}/provider-config` | `WORKSPACE_ADMIN` | Req: `{ activeProvider, ocrModel, llmModel, visionModel, settings, rowVersion }` -> `200` / `409 CONCURRENCY_CONFLICT`; log `provider_switched` |
| `POST /workspaces/{workspaceId}/provider-config/test` | `WORKSPACE_ADMIN` | Req: `{ providerType? }` -> `200`: `{ reachable, latencyMs, capabilities, diagnostics[] }` |

#### B. Document Types, Schema Versions & Output Destinations

| Method & Route | Allowed Roles | Purpose & Key DTOs / Status Codes |
| :--- | :--- | :--- |
| `GET /document-types?status=ACTIVE\|ARCHIVED` | All | `200`: list document types + current version summary + destination flags |
| `POST /document-types` | `WORKSPACE_ADMIN` | Req: `{ name, description?, defaultProcessingMode, schema, destination: { enableDynamicJsonDb, enableExcelExport } }` -> `201 Created` (สร้าง Type + v1 + Destination ใน transaction เดียว) / `409 CONFLICT_DUPLICATE_NAME` |
| `GET /document-types/{documentTypeId}` | All | `200`: full metadata + current `DocumentTypeVersion` + `OutputDestinationConfig` + `versions[]` + `excelTemplates[]` |
| `PUT /document-types/{documentTypeId}` | `WORKSPACE_ADMIN` | Req: `{ name, description?, defaultProcessingMode, schema?, rowVersion }` -> ถ้า `schema` เปลี่ยนสร้าง `DocumentTypeVersion` ใหม่ (`v+1`) และ carry forward destination ที่ยัง valid; คืน `200` / `409` / `422` |
| `POST /document-types/{documentTypeId}/archive` | `WORKSPACE_ADMIN` | เปลี่ยน status เป็น `ARCHIVED` (ห้ามลบข้อมูลเอกสารเก่า); `200 OK` |
| `POST /document-types/{documentTypeId}/excel-templates` | `WORKSPACE_ADMIN` | `multipart/form-data`: `file` (`.xlsx` <= 10 MB) -> parse sheets + formula cell coordinates ทันที -> `201`: `{ excelTemplateId, versionNumber, fileName, sheets: [{ name, formulaCells: ["D15", ...] }] }` |
| `PUT /document-types/{documentTypeId}/destination` | `WORKSPACE_ADMIN` | Req: `{ enableDynamicJsonDb, enableExcelExport, excelTemplateId?, excelMapping? }` -> validate BR-05, BR-07 (syntax, field existence, duplicate cell, formula cell collision) -> `200` / `422 EXCEL_MAPPING_INVALID` / `422 EXCEL_FORMULA_CELL_PROTECTED` |

#### C. Document Upload, Queue & Real-Time Status (SSE + Polling)

| Method & Route | Allowed Roles | Purpose & Key DTOs / Status Codes |
| :--- | :--- | :--- |
| `GET /documents?documentTypeId=&reviewStatus=&jobStatus=&q=&page=1&pageSize=20` | All | `200`: paginated items (`documentId`, `originalFileName`, `documentTypeName`, `pageCount`, `reviewStatus`, `latestJob`, `runCount`, `dbSyncStatus`, `exportStatus`, `createdAt`) |
| `POST /documents` | `WORKSPACE_ADMIN`, `OPERATOR` | `Idempotency-Key` supported. `multipart/form-data`: `file` (PDF/JPG/PNG <= 20 MB), `documentTypeId`, `processingMode?` (default from Type), `providerType?` (default from Workspace), `mockScenario?`. ตรวจ magic bytes + PdfPig page count + Capability Guard -> สร้าง `Document` + `ProcessingQueueItem` -> `201 Created`: `{ document, job }` (`413`, `415`, `422`) |
| `GET /documents/{documentId}` | All | `200`: `{ document, documentTypeVersion, destination, latestJob, activeJobs[], runsSummary[], currentRevision, latestApprovedRevision, dbCommit, latestExport, exportStatus: "NOT_EXPORTED"|"UP_TO_DATE"|"STALE" }` |
| `GET /documents/{documentId}/file` | All | `200`: binary stream (`Content-Disposition: inline`, `X-Content-Type-Options: nosniff`) สำหรับ Split-View viewer |
| `GET /jobs?lane=&status=&documentId=` | All | `200`: queue items พร้อม `queuePosition` (1-based สำหรับ `LOCAL_CPU` `QUEUED`), `progressStage`, `currentPage`, `totalPages`, `elapsedMs` |
| `GET /jobs/{jobId}` | All | `200`: polling detail ของ job เดี่ยว |
| `GET /jobs/stream?documentId=` | All | **SSE (`text/event-stream`)**: ส่ง events `job.queued`, `job.started`, `job.progress`, `job.completed`, `job.failed`, `job.cancelled`, `queue.positions_updated` + `: heartbeat` ทุก 15s (ดูหมายเหตุ header ด้านล่าง) |
| `POST /documents/{documentId}/runs` | `WORKSPACE_ADMIN`, `OPERATOR` | `Idempotency-Key` supported. Req: `{ providerType, processingMode, mockScenario?, mockLatencyMs? }` -> ตรวจ Capability Guard + Page Limit -> `202 Accepted`: `{ job }` |
| `POST /jobs/{jobId}/cancel` | `WORKSPACE_ADMIN` (all), `OPERATOR` (own only) | ตรวจ `Operator` ต้องตรง `requested_by_actor == X-Actor-Id` (`403` ถ้าไม่ใช่) -> `200`: `{ jobId, status, cancelRequested }` |
| `POST /jobs/{jobId}/retry` | `WORKSPACE_ADMIN`, `OPERATOR` | Req (optional override): `{ providerType?, processingMode? }` -> สร้าง job ใหม่จาก job ที่ `FAILED`/`CANCELLED` -> `202 Accepted`: `{ job }` |

> **SSE Header Implementation Note `[specified]`:** Browser native `EventSource` ส่ง custom header (`X-Workspace-Id`, `X-Actor-Role`) ไม่ได้ ดังนั้น Next.js ต้องใช้ `fetch()` stream (หรือ `@microsoft/fetch-event-source`) เพื่อส่ง header ชุดเดียวกับ REST API และเปิด Polling fallback (`GET /api/v1/jobs` ทุก 4 วินาที) อัตโนมัติเมื่อ SSE หลุด

#### D. Split-View Review (Mode A), Cross-Run Compare (Mode B), Edit & Approve

| Method & Route | Allowed Roles | Purpose & Key DTOs / Status Codes |
| :--- | :--- | :--- |
| `GET /documents/{documentId}/runs` | All | `200`: list ทุก `ExtractionRun` (`runId`, `runNumber`, `providerType`, `processingMode`, `ocrModel`, `llmOrVisionModel`, `runStatus`, `totalDurationMs`, `createdAt`, `validationIssueCount`) |
| `GET /documents/{documentId}/runs/{runId}` | All | `200`: full run รวม `rawOcrText`, `rawModelOutput`, `extractedDataJson`, `parseErrorMessage`, `validationIssues[]` |
| `GET /documents/{documentId}/compare?leftRunId={a}&rightRunId={b}` | All | `200`: `{ leftRun, rightRun, fieldDiffs: [{ fieldKey, label, dataType, leftValue, rightValue, isDifferent }], lineItemDiffs: [...] }` และบันทึก event `compare_opened` |
| `POST /documents/{documentId}/compare/resolve` | `WORKSPACE_ADMIN`, `OPERATOR` | Req: `{ leftRunId, rightRunId, strategy: "PROMOTE_LEFT"|"PROMOTE_RIGHT"|"FIELD_PICK", resolvedDataJson, fieldProvenance, rowVersion }` -> สร้าง `DocumentRevision (COMPARE_RESOLVED)` + log `compare_resolved` -> `201`: `{ revision, validation }` |
| `PUT /documents/{documentId}/draft` | `WORKSPACE_ADMIN`, `OPERATOR` | Req: `{ dataJson, baseRevisionId?, rowVersion }` -> บันทึก `DocumentRevision (DRAFT)` แม้ validation ยังไม่ผ่าน (BR-14), คำนวณ field-level diff (old -> new) ลง `AuditEvents (field_edited)` -> `200`: `{ revision, validation: { isValid, errors[] } }` |
| `POST /documents/{documentId}/approve` | `WORKSPACE_ADMIN`, `OPERATOR` | `Idempotency-Key` supported. Req: `{ dataJson, sourceRunId?, rowVersion, commitDbIfEnabled?: true }` -> รัน BR-16 Validation Gate -> ถ้าไม่ผ่านคืน `422 APPROVAL_VALIDATION_FAILED` พร้อม `errors[]` -> ถ้าผ่านสร้าง `DocumentRevision (APPROVED)`, อัปเดต `Documents.review_status = APPROVED` และ `latest_approved_revision_id`, log `document_approved`; หาก `commitDbIfEnabled=true` และเปิด `Dynamic JSON DB` จะ upsert `DynamicJsonRecords` (`commit_version + 1`) และ log `json_db_saved` ใน transaction เดียว -> `200`: `{ document, approvedRevision, dbCommit?, exportStatus }` |

#### E. Dynamic JSON DB & Excel Export

| Method & Route | Allowed Roles | Purpose & Key DTOs / Status Codes |
| :--- | :--- | :--- |
| `POST /documents/{documentId}/commit-db` | `WORKSPACE_ADMIN`, `OPERATOR` | `Idempotency-Key` supported. Explicit/retryable commit สำหรับ `APPROVED` revision -> Idempotent หาก `DynamicJsonRecords.approved_revision_id == latest_approved_revision_id` -> `200`: `{ recordId, commitVersion, approvedRevisionId, alreadyUpToDate }` |
| `GET /dynamic-records?documentTypeId=&documentId=&page=1&pageSize=20` | All | `200`: list records ในตารางกลาง Dynamic JSON DB พร้อม `commitVersion`, `payloadJson`, `documentTypeVersionId`, `sourceRunId` |
| `POST /documents/{documentId}/exports/excel` | `WORKSPACE_ADMIN`, `OPERATOR` | `Idempotency-Key` supported. ต้องมีสถานะ `APPROVED` และ `enable_excel_export = true` -> render `.xlsx` ผ่าน `ClosedXML` -> บันทึกไฟล์ + row `ExcelExportArtifacts` + log `excel_exported` -> `201`: `{ exportId, fileName, revisionNumber, isStale: false, downloadUrl }` |
| `GET /documents/{documentId}/exports` | All | `200`: list export history ของเอกสาร พร้อม `isStale` คำนวณสด |
| `GET /exports/{exportId}/download` | All (`VIEWER` อนุญาตเฉพาะไฟล์ที่ Approve แล้วตาม PRD) | `200`: binary `.xlsx` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) |

#### F. Revisions & Audit Trail

| Method & Route | Allowed Roles | Purpose & Key DTOs / Status Codes |
| :--- | :--- | :--- |
| `GET /documents/{documentId}/revisions` | All | `200`: revision timeline (`revisionNumber`, `revisionKind`, `isValid`, `createdByActor`, `createdByRole`, `createdAt`) |
| `GET /audit-events?documentId=&eventType=&page=1&pageSize=50` | All | `200`: paginated append-only audit events ครบทั้ง 13 event types ของ PRD/Prism + schema/destination changes |

---

## 7. Excel Template Mapping Engine, Dynamic JSON Commit & Stale Export Design

### 7.1 Library Choice `[specified]`

- ใช้ **`ClosedXML` (MIT License)** บน `.NET 10` (ห้ามใช้ `EPPlus` เพื่อเลี่ยง commercial license restriction)

### 7.2 Excel Mapping JSON Contract (`OutputDestinationConfigs.excel_mapping_json`)

```json
{
  "sheetName": "Invoice",
  "singleCellMappings": [
    { "cell": "B2", "fieldKey": "invoice_no" },
    { "cell": "E2", "fieldKey": "issue_date" },
    { "cell": "E20", "fieldKey": "grand_total" }
  ],
  "rowRepeatMappings": [
    {
      "arrayFieldKey": "line_items",
      "startRow": 10,
      "insertMode": "INSERT_ROWS",
      "columns": [
        { "column": "A", "itemFieldKey": "description" },
        { "column": "B", "itemFieldKey": "quantity" },
        { "column": "C", "itemFieldKey": "unit_price" },
        { "column": "D", "itemFieldKey": "amount" }
      ]
    }
  ]
}
```

### 7.3 Validation & Rendering Rules (BR-07)

1. **Mapping Save-Time Validation:**
   - `sheetName` ต้องมีอยู่ใน `ExcelTemplate.sheets_metadata_json`
   - พิกัด Cell (`^[A-Z]{1,3}[1-9][0-9]*$`) และ Column (`^[A-Z]{1,3}$`) ถูกต้อง
   - `fieldKey` / `itemFieldKey` ต้องมีอยู่ใน `DocumentTypeVersion.schema_json` ปัจจุบัน
   - ห้าม Map 2 ฟิลด์ลง Cell เดียวกัน และห้าม Single-Cell ทับ `startRow` + คอลัมน์ของ `rowRepeatMappings`
   - **Formula Cell Protection:** ห้าม Map ลง Cell ที่อยู่ในรายการ `formulaCells` ของ template (`422 EXCEL_FORMULA_CELL_PROTECTED`)
2. **Export-Time Rendering Rules:**
   - โหลดไฟล์เทมเพลตแบบ read-only เข้า `XLWorkbook` แล้วเขียนลงไฟล์ Export ใหม่ (ไม่แก้ไฟล์ต้นฉบับ)
   - สำหรับ `rowRepeatMappings`: ถ้ามี `N` แถว (`N > 1`) และ `insertMode = INSERT_ROWS` ให้ insert `N - 1` แถวใต้ `startRow` พร้อม copy style จาก `startRow` เพื่อให้สูตรสรุปด้านล่าง (เช่น `SUM`) ขยับลงอัตโนมัติ; หากมี cell สูตรใน `startRow` ที่ไม่ได้ map (เช่น `=B10*C10`) ให้ copy สูตรลงทุกแถวที่แทรก และห้ามเขียนทับ cell ที่มี `HasFormula == true`
   - **Typed Cell Writing:** เขียน `number` เป็น `double/decimal`, `date` เป็น `DateTime` (คง number format ของ template cell), `boolean` เป็น `bool`
   - **CSV/Excel Formula Injection Guard:** ค่า `string` ที่ขึ้นต้นด้วย `=`, `+`, `-`, `@`, `\t`, `\r` ต้องเขียนเป็น text literal เท่านั้น (ClosedXML ตั้งค่า text value + ป้องกันการตีความเป็นสูตร และกำหนด policy prefix `'` เมื่อจำเป็นตาม Security Spec ของ Forge)
   - **Single-Cell + Row-Repeat Order:** ประมวลผล `singleCellMappings` ที่อยู่เหนือ `startRow` ก่อน หรือปรับพิกัด cell ที่อยู่ต่ำกว่า `startRow` ด้วย offset `+(N - 1)` เมื่อมีการ insert rows! *(จุดเสี่ยงสำคัญที่ต้องระบุชัดให้ Forge ไม่งั้น `grand_total` ที่อยู่แถว `E20` จะถูกเขียนผิดแถวเมื่อ `line_items` มี >1 แถว!)*

### 7.4 Re-Edit After Commit & Stale Export Detection

```mermaid
flowchart LR
    A1["Approve Rev 1"] --> DB1["DynamicJsonRecord\ncommit_version=1 (Rev 1)"]
    A1 --> EX1["Export #1 (.xlsx)\napproved_revision_id = Rev 1\nisStale = false"]
    EX1 --> ED["Operator Re-edits Field"]
    ED --> DR["Save Draft Rev 2\n(review_status = NEEDS_REVIEW\nlatest_approved = Rev 1)"]
    DR --> A2["Re-Approve Rev 2\n(latest_approved = Rev 2)"]
    A2 --> DB2["DynamicJsonRecord Updated\ncommit_version=2 (Rev 2)"]
    A2 --> ST["Export #1 auto-evaluates:\nisStale = true\n(UI displays Stale Badge + Re-export CTA)"]
```

- **Derived, Never Desynced:** `isStale` ไม่เก็บเป็น column boolean ที่เสี่ยงลืมอัปเดต แต่คำนวณทุกครั้งจาก `export.approved_revision_id != document.latest_approved_revision_id` (และหากมี `DRAFT` ที่ใหม่กว่า `latest_approved_revision_id` ให้ส่ง `hasUnapprovedDraft = true` ควบคู่ไปด้วย)

---

## 8. Non-Functional Requirements (Security, Audit, Observability, Rollback)

| Category | Mandatory Specification |
| :--- | :--- |
| **Network & Secret Boundary** | `.NET 10` bind `127.0.0.1:5000`, OCR Worker `127.0.0.1:8001`, `llama-server` `127.0.0.1:8080` เท่านั้นใน MVP; ห้ามเก็บ Azure/Foundry API Key ใน SQL Server, Git, หรือ Next.js client bundle (`NEXT_PUBLIC_*`); เก็บเฉพาะ `secret_ref` ใน DB และอ่านค่าจริงจาก Env / User Secrets |
| **File Upload Security** | ตรวจทั้ง extension, MIME type และ **Magic Bytes** (`%PDF-`, `FF D8 FF`, `89 50 4E 47`), บังคับ size cap 20 MB (Doc) / 10 MB (Excel) ที่ Kestrel + Multipart limit, เก็บไฟล์ด้วย UUID filename เท่านั้น, ส่ง `X-Content-Type-Options: nosniff` ตอน stream ไฟล์ |
| **Concurrency & Transactions** | ใช้ SQL Server transactions สำหรับทุก state transition + AuditEvent (เขียน AuditEvent ใน transaction เดียวกับ business change เสมอ); ใช้ `ROWVERSION` กัน concurrent edit บน `WorkspaceProviderConfigs`, `DocumentTypes`, `Documents` |
| **Idempotency** | Mutating endpoints (`upload`, `re-run`, `approve`, `commit-db`, `export`) รองรับ `Idempotency-Key` เก็บใน `IdempotencyRecords` อายุ 24 ชั่วโมง |
| **Audit Trail Coverage** | ครอบคลุมครบทุกเหตุการณ์ใน `01-prd.md` (BR-17 & Prism events): `document_uploaded`, `job_queued`, `job_started`, `job_completed`, `job_failed`, `job_cancelled`, `field_edited`, `compare_opened`, `compare_resolved`, `document_approved`, `json_db_saved`, `excel_exported`, `provider_switched` + `document_type_created/updated/archived`, `destination_updated` |
| **Migration & Rollback Plan** | Strata ใช้ forward-only versioned SQL/EF migrations; ทุกตารางใหม่สามารถ rollback ใน dev ด้วย down-script หรือ clean container recreate; การแก้ Schema ของ Document Type ในระดับ application เป็น non-destructive versioned rows (BR-04) จึง rollback กลับ version ก่อนหน้าได้โดยเปลี่ยน pointer `current_version_id` |

---

## 9. Architectural Risks & Pushbacks (ต้องรับรู้ก่อนเริ่มเฟส 3)

1. **RAM 16 GB Headroom ต่ำมากเมื่อรันทุก Service พร้อมกัน `[verified: Benchmark]`:** Free RAM บนเครื่องจริงมีเพียง `4.51-5.90 GB` หากเปิด SQL Server `2 GB` + `llama-server` `3.4 GB` + `openthaiocr` `0.43 GB` + Next.js/.NET พร้อมกันจะทะลุ 6 GB และเกิด Windows paging -> **บังคับใช้** SQL Server `max server memory = 1,536 MB`, รัน OCR/LLM แบบ serial และเปิด `LocalLlmLifecycleManager` ปิด `llama-server` หลัง idle 60s
2. **`llama-server` ไม่มี `keep_alive` ในตัว `[specified]`:** ห้ามสันนิษฐานว่ามี CLI flag เหมือน Ollama; Forge ต้องเขียน `LocalLlmLifecycleManager` (process supervisor + idle timer + mode `ManagedOnDemand` / `External`)
3. **Dense 5-Page Thai PDF เสี่ยงล้น `num_ctx=4096` `[inferred]`:** ภาษาไทยใช้ token สูงกว่าอังกฤษ หาก 5 หน้าแน่นเกิน ~2,600 tokens ต้องตรวจผ่าน `POST /tokenize` ก่อนยิง LLM และ fallback เป็น `PARSE_ERROR (CONTEXT_BUDGET_EXCEEDED)` พร้อมเก็บ `raw_ocr_text` ครบถ้วน ห้ามตัดทิ้งเงียบๆ
4. **Row-Repeat Insertion ทำให้ Single-Cell ด้านล่างเลื่อนแถว `[specified]`:** ถ้า Excel Template มี `line_items` เริ่มแถว 10 และ `grand_total` อยู่ที่ `E20` เมื่อแทรก 5 แถว `E20` จะเลื่อนเป็น `E24` Engine ของ Forge ต้องคำนวณ row offset ของ single-cell ที่อยู่ใต้ `rowRepeat.startRow` หรือสั่งเขียน single-cell ก่อน/หลังตาม rule ที่ชัดเจนและมี unit test คุม
5. **Browser `EventSource` ส่ง Custom Header ไม่ได้ `[specified]`:** ห้ามใช้ `new EventSource()` เปล่ากับ `X-Workspace-Id`/`X-Actor-Role`; ให้ Loom ใช้ `fetch()` stream + Polling fallback

---

## 10. Forge-Ready Build Sequence (Phase 3 Execution Units)

| Unit | Owner | Deliverable (Small Verifiable Unit) | Verification Gate |
| :--- | :--- | :--- | :--- |
| **U1: Infra & Local AI Workers** | Bastion | Docker Compose SQL Server (`1536 MB` cap), Python `openthaiocr 2.2.1` + `pypdfium2` FastAPI worker (`:8001`), `llama-server` config & preflight check (รวม VC++ redist check) | `GET :8001/health` + `POST :8001/ocr/page` ผ่าน; SQL Server connect & memory cap verified |
| **U2: DB Schema & Seed** | Strata -> Forge | DDL/Migrations ครบ 14 ตาราง + Filtered Unique Index (`LOCAL_CPU` single-queue) + Append-only permissions + Seed default workspace | Migration up/down สะอาด; DB constraint tests reject invalid states (BR-01, BR-05, BR-12, BR-16) |
| **U3: Core `.NET 10` Foundation & Workspace/DocType APIs** | Forge | `IMvpActorContextResolver`, Role Policy Authz, RFC 9457 ProblemDetails, Idempotency filter, Workspace/Provider Config API, DocumentType + Versioning + Destination + Excel Template upload/inspect API | Integration tests ครบ RBAC 3 roles, versioning immutability, Excel mapping & formula cell rejection |
| **U4: Provider Abstraction & Local/Mock Pipelines** | Forge | `IDocumentExtractionProvider`, Capability Guard, `MockFoundryExtractionProvider` (deterministic + chaos knobs), `LocalLlmLifecycleManager`, `LocalCpuExtractionProvider` (OCR per-page + `/tokenize` guard + `llama-server` JSON + Parse Error fallback) | Unit + E2E tests: Vision บน Local CPU โดนบล็อก `422`, Mock Foundry คืน JSON ครบตาม schema, Local CPU รันไฟล์ไทยได้จริงและคืนแรมหลัง idle |
| **U5: Dual-Lane Queue, SSE, Cancel, Retry & Crash Recovery** | Forge | `LocalCpuQueueWorker` (FIFO `concurrency=1`), `FoundryQueueWorker` (independent), Lease/Heartbeat reaper, Cancel/Retry endpoints, `GET /jobs/stream` SSE + Polling | Concurrency test ยืนยัน Local CPU รันทีละ 1 งานจริง, Mock Foundry ไม่รอ Local CPU, Cancel queued/processing คืน slot ทันที |
| **U6: Review, Cross-Run Compare, Approval, DB Commit & Excel Export** | Forge | Draft edit + field diff audit, Cross-Run Compare diff/resolve (`PROMOTE` / `FIELD_PICK`), Strict Validation Gate + Approve, Idempotent `DynamicJsonRecords` commit, `ClosedXML` Export (single-cell + row-repeat + row-offset + formula preservation + stale detection) | E2E test: Upload -> Run Local + Re-run Mock -> Compare & Pick -> Approve -> Commit DB -> Export `.xlsx` (เปิดตรวจสูตร/format) -> Re-edit -> Re-approve -> `isStale=true` & `commit_version=2` |
| **U7: Next.js Web UI (6 Core Screens)** | Loom | Workspace/Role Switcher + Provider Settings, Document Type & Excel Mapping Builder, Upload & Queue Dashboard (SSE+Polling), Split-View Review/Edit, Cross-Run Compare, History & Audit Timeline | Responsive UI ตรงตาม API Spec, แสดง Empty/Error/Parse-Error/Stale states ครบ |
| **U8: QA, Adversarial & Performance Verification** | Anvil / Rivet | E2E test matrix, RBAC negative tests, 6-page PDF Local CPU rejection, timeout/cancel/crash recovery tests, 16 GB RAM stability test | Zero P0/P1 defects; RAM และ latency อยู่ในกรอบ `02-local-ai-benchmark.md` |

---

## 11. Explicit Handoff Blocks

### 11.1 Handoff to Strata (Phase 2.2 - SQL Server DDL, Indexing & Locking)
- **Scope:** ออกแบบ Physical Schema (SQL Server T-SQL DDL / EF Core mapping) จาก 14 entities ในหัวข้อ **3.2**
- **Must-Enforce DB Constraints:**
  1. Filtered Unique Index บน `ProcessingQueueItems(queue_lane) WHERE queue_lane = 'LOCAL_CPU' AND status = 'PROCESSING'` เพื่อล็อก Single-Queue Local CPU ที่ระดับ DB
  2. Filtered Unique Index บน `ProcessingQueueItems(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL`
  3. Atomic Queue Claim query ต้องใช้ `WITH (UPDLOCK, READPAST, ROWLOCK)` + `TOP (1) ... ORDER BY queue_seq ASC`
  4. `CHECK` constraints สำหรับ BR-05 (`enable_dynamic_json_db = 1 OR enable_excel_export = 1`), BR-07 (`enable_excel_export = 0 OR excel_template_id IS NOT NULL`), BR-16 (`revision_kind <> 'APPROVED' OR is_valid = 1`), และขนาดไฟล์
  5. `ROWVERSION` บน `WorkspaceProviderConfigs`, `DocumentTypes`, `Documents`
  6. `AuditEvents` ต้องออกแบบ Append-only (แยก DB role permission `INSERT/SELECT` หรือ trigger ป้องกัน `UPDATE/DELETE`)
  7. Indexing สำหรับ Queue Dashboard (`(workspace_id, queue_lane, status, queue_seq)`), Document list (`(workspace_id, review_status, created_at DESC)`), Audit Timeline (`(workspace_id, document_id, audit_event_id DESC)`), และ Dynamic JSON (`(workspace_id, document_type_id, updated_at DESC)`)
  8. SQL Server Docker tuning: ตั้ง `max server memory = 1536` MB ใน init script และหลีกเลี่ยง `VARBINARY(MAX)` สำหรับไฟล์เอกสาร

### 11.2 Handoff to Bastion (Phase 2.4 - Local Infrastructure, Docker & Worker Runtime)
- **Scope:** เตรียม Docker Compose, runtime scripts, health/preflight checks และ environment template ตาม Topology หัวข้อ **2.1-2.2**
- **Must-Include Runtime Items:**
  1. **SQL Server Container:** Port `127.0.0.1:1433`, Docker memory limit `2048m`, SQL `max server memory = 1536 MB`, persistent volume
  2. **Python OCR Worker (`:8001`):** `uv` + Python 3.12 + `openthaiocr 2.2.1` (`backend="openvino"`, `threads=4`) + `pypdfium2` + FastAPI (single worker process ห้ามใช้ `--workers > 1`) พร้อม `GET /health` และ `POST /ocr/page`
  3. **`llama-server` Portable Asset:** ใช้ `qwen2.5-3b-instruct-q4_k_m.gguf` ด้วย args มาตรฐาน `--host 127.0.0.1 --port 8080 -np 1 -c 4096 -t 4` และรองรับให้ `.NET 10` `LocalLlmLifecycleManager` สั่ง start/stop เองได้ (ผ่าน env `LOCAL_LLM_LIFECYCLE_MODE=ManagedOnDemand|External`, `LOCAL_LLM_EXE_PATH`, `LOCAL_LLM_MODEL_PATH`, `LOCAL_LLM_IDLE_UNLOAD_SECONDS=60`)
  4. **Storage & Secret Env Template:** กำหนด `STORAGE_ROOT` (local dir นอก webroot), `CORS_ALLOWED_ORIGINS=http://127.0.0.1:3000,http://localhost:3000`, และ placeholder env สำหรับอนาคต (`FOUNDRY_API_KEY_DEFAULT=`) โดยไม่ commit secret จริง
  5. **Preflight Check Script (Non-Admin):** ตรวจพอร์ต `3000, 5000, 1433, 8001, 8080`, ตรวจ `.NET 10 SDK`, Docker Desktop, พื้นที่ disk, และตรวจเวอร์ชัน `msvcp140.dll` / `vcruntime140_1.dll` พร้อมแจ้งคำเตือนให้ผู้ใช้ติดตั้ง VC++ Redistributable 2015-2022 x64 เองหากไม่ครบ (ห้ามรัน OS Admin installer เอง `[verified: Benchmark]`)
