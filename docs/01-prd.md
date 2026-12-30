# PRD / Business Requirements: Customizable Document OCR Platform (MVP)

> Source: Compass (Phase 1.1) + Confirmed User Decisions (Phase 2 Gate)
> Project Workspace: `C:\Users\PC\OpenBot\Shared\doc-ocr`

## Confirmed User Decisions (Locked for MVP)
1. **JSON -> DB Destination (MVP):** ตารางกลาง Dynamic JSON ใน SQL Server (ยังไม่ทำ external target table mapping)
2. **Compare Feature (MVP):** รองรับทั้ง 2 แบบ ได้แก่ (ก) Split-view เทียบภาพเอกสารต้นฉบับคู่กับผลสกัดเพื่อ Review/Edit และ (ข) Cross-run / Cross-model Compare (เทียบผลข้ามรัน/ข้ามโมเดล เช่น Local vs Mock Foundry)
3. **Foundry Integration (MVP):** ทำ Provider Interface + `Mock Foundry` ไว้ก่อน (พร้อมเสียบ Azure AI Foundry / Microsoft Foundry endpoint จริงภายหลัง)
4. **Local AI Runtime & Stack:** `llama-server` แบบพกพา (`-np 1`, `num_ctx=4096`, `threads=4..6`, `keep_alive` สั้นคืน RAM 3.4 GB) + `openthaiocr 2.2.1` (OpenVINO, `threads=4`, HTTP worker) + Docker SQL Server (`max server memory <= 1,536-2,048 MB`) + `.NET 10` + `Next.js / Tailwind / shadcn/ui`
5. **Local CPU vs Vision Pipeline:** Local CPU = 2-stage OCR (`openthaiocr 2.2.1` -> `qwen2.5:3b` JSON); โหมด Vision = ผ่าน Provider Interface (`Mock Foundry` ใน MVP, Azure AI Foundry จริงภายหลัง); Async Queue + แยก Timeout (OCR 30s/หน้า, LLM 180s/หน้า, multi-page 300-600s) และจำกัด ~5 หน้า/ไฟล์บน Local CPU
6. **Auth/RBAC (MVP):** ใช้ Workspace / Role Switcher (`Workspace Admin`, `Operator / Reviewer`, `Viewer / Auditor`) ก่อน ยังไม่ทำระบบ Login/Identity เต็มรูปแบบ
7. **PDF Multi-page (MVP):** สกัดรวมเป็น **1 JSON record ต่อ 1 ไฟล์**
8. **Excel Export (MVP):** ส่งออก **1 เอกสารต่อ 1 ไฟล์ `.xlsx`** ตามเทมเพลต (รองรับ single-cell และ row-repeat mapping)

---

## 1. Problem Statement และขอบเขต (MVP vs Non-Goals)

**Problem Statement:**
ผู้ใช้ต้องจัดการเอกสารหลายรูปแบบ (เช่น นามบัตร ใบเสร็จ เอกสารเฉพาะงาน) ที่มีโครงสร้างข้อมูลและปลายทางต่างกัน แต่ระบบ OCR ทั่วไปฟิกซ์รูปแบบตายตัว ปรับโมเดล/ผู้ให้บริการตาม Workspace ไม่ได้ และไม่มีขั้นตอนตรวจเทียบ แก้ไข และเก็บประวัติที่ตรวจสอบย้อนหลังได้ ระบบนี้ต้องรองรับการกำหนดประเภทเอกสารและปลายทางได้เอง รันได้จริงบนเครื่อง Local CPU แบบคิวเดี่ยว (single-queue) และสลับไปใช้ Azure AI Foundry / Microsoft Foundry ในระดับ Workspace ได้ `[confirmed]`

| หัวข้อ | MVP (Must-Have) | Non-Goals (ไม่ทำใน MVP / เฟสถัดไป) |
| :--- | :--- | :--- |
| Document Type & Schema | ผู้ใช้สร้าง/แก้ไขประเภทเอกสาร เลือกโหมดเริ่มต้น (`OCR` หรือ `Vision`) และกำหนดโครงสร้างฟิลด์เองได้ `[confirmed]` | AI เดาประเภทเอกสารอัตโนมัติ (Auto-classification) |
| Output Destination | 1) บันทึก Dynamic JSON ลงตารางกลาง SQL Server `[confirmed]` 2) Export ไฟล์ Excel (`.xlsx`) ตามเทมเพลตที่กำหนด (1 เอกสาร/ไฟล์) `[confirmed]` | Map JSON ลงตารางปลายทางภายนอก, Batch Export หลายเอกสารลงไฟล์เดียว, Webhook/API push ภายนอก |
| Model & Provider | ตั้งค่า Provider/Model ระดับ Workspace รองรับ Local CPU (`openthaiocr 2.2.1` + `qwen2.5:3b`) + Provider Interface + `Mock Foundry` `[confirmed]` | ต่อ Azure AI Foundry / Microsoft Foundry endpoint จริง และระบบจัดการ Billing/Quota จริง |
| Auth / Access | Workspace / Role Switcher (`Workspace Admin`, `Operator/Reviewer`, `Viewer/Auditor`) `[confirmed]` | ระบบ Login / SSO / Identity เต็มรูปแบบ |
| Execution & Queue | อัปโหลดผ่าน Web UI, บังคับ Single-queue (ทีละ 1 งาน) สำหรับ Local CPU พร้อมแสดงสถานะคิว, PDF 1 JSON/ไฟล์ (Local CPU จำกัด ~5 หน้า/ไฟล์) `[confirmed]` | Parallel inference บน Local CPU, GPU cluster orchestration, แตก 1 JSON ต่อ 1 หน้า, Folder watch/Email ingestion |
| Review, Compare & Edit | รองรับ Compare 2 แบบ: (ก) Split-view เทียบภาพเอกสารคู่ผลสกัดเพื่อ Review/Edit (ข) Compare ข้ามรัน/ข้ามโมเดล พร้อมแก้ไขค่าได้ `[confirmed]` | Approval workflow หลายระดับ (Maker-Checker 2+ ขั้น) |
| History & Audit Trail | เก็บประวัติรันทุกครั้ง ประวัติการแก้ค่า (เก่า -> ใหม่, ผู้แก้, เวลา) และประวัติการ Export/Save `[confirmed]` | Retention policy อัตโนมัติ / Compliance export ขั้นสูง |

---

## 2. Actors & Permissions Matrix (via Workspace/Role Switcher in MVP)

| ความสามารถ | Workspace Admin | Operator / Reviewer | Viewer / Auditor |
| :--- | :---: | :---: | :---: |
| ตั้งค่า Workspace และเลือก Provider/Model (Local CPU vs Mock Foundry) | ได้ | ไม่ได้ | ไม่ได้ |
| สร้าง / แก้ไข / Archive ประเภทเอกสาร (Document Type) และ Field Schema | ได้ | ไม่ได้ | ไม่ได้ |
| ตั้งค่าปลายทาง Output และอัปโหลด/Map Excel Template | ได้ | ไม่ได้ | ไม่ได้ |
| อัปโหลดเอกสาร, เลือกประเภทเอกสาร และสั่งรัน/รันซ้ำ (OCR หรือ Vision) | ได้ | ได้ | ไม่ได้ |
| ดูสถานะคิวและยกเลิกงานที่รอคิว (Cancel Queued) | ได้ (ทุกงานใน Workspace) | ได้ (เฉพาะงานตนเอง) | ดูได้อย่างเดียว |
| Split-view Review, Cross-run Compare, Edit ผลสกัด และ Approve/Commit | ได้ | ได้ | ไม่ได้ |
| สั่งบันทึก Dynamic JSON DB และดาวน์โหลด Export Excel | ได้ | ได้ | ดาวน์โหลดไฟล์ที่ Approve แล้วได้ |
| ดูประวัติเอกสาร ประวัติรัน และ Audit Trail | ได้ | ได้ | ได้ |

---

## 3. Business Rules & Validation Rules

### 3.1 Document Type & Field Schema
- **BR-01 (Uniqueness):** ชื่อ Document Type ห้ามซ้ำภายใน Workspace เดียวกัน
- **BR-02 (Processing Mode):** ทุก Document Type ต้องระบุโหมดประมวลผลเริ่มต้นเป็น `OCR` หรือ `Vision` และอนุญาตให้ Operator เปลี่ยนโหมด/โมเดลรายรันตอนสั่ง Re-run ได้เพื่อรองรับการเทียบผลข้ามโมเดล
- **BR-03 (Field Definition):** ฟิลด์ใน Schema รองรับชนิดข้อมูลพื้นฐาน `string`, `number`, `date`, `boolean` และตารางรายการย่อย `line_items` โดยแต่ละฟิลด์ต้องกำหนด `field_key` (ไม่ซ้ำใน Type เดียวกัน), `label`, `data_type` และ `required`
- **BR-04 (Versioning & Safe Archive):** ห้ามลบ Document Type ที่มีเอกสารใช้งานแล้ว ให้เปลี่ยนสถานะเป็น `Archived` แทน การแก้ Schema ต้องสร้างเวอร์ชันใหม่โดยไม่กระทบข้อมูลของเอกสารที่รันไปแล้ว

### 3.2 Output Destinations (Dynamic JSON DB & Excel Template)
- **BR-05 (Destination Choice):** Document Type 1 ประเภทเลือกปลายทางได้อย่างน้อย 1 แบบ ระหว่าง `Dynamic JSON DB` และ `Excel Template` (หรือเปิดคู่ทั้งสองแบบได้)
- **BR-06 (Dynamic JSON DB):** บันทึกผลสกัดเป็น JSON ลงตารางกลาง SQL Server ได้เฉพาะผลลัพธ์สถานะ `Approved` โดยผูกกับ Workspace, Document, Document Type Version และ Run ต้นทาง เพื่อให้ย้อนรอยได้
- **BR-07 (Excel Template Mapping):**
  - รองรับไฟล์เทมเพลต `.xlsx` ขนาดไม่เกิน 10 MB ส่งออก 1 เอกสารต่อ 1 ไฟล์
  - รองรับการ Map 2 รูปแบบ: (1) Single-cell mapping (เช่น `B2` <- `company_name`) และ (2) Row-repeat mapping สำหรับรายการย่อย (เช่น `A10:D10` <- `items[]`)
  - Validation ก่อนบันทึก: ตำแหน่ง Cell ต้องถูกต้อง, ฟิลด์ที่ Map ต้องมีอยู่ใน Schema ปัจจุบัน และห้าม Map 2 ฟิลด์ลง Cell เดียวกัน
  - ตอน Export ต้องรักษาการจัดรูปแบบและสูตรเดิมในเทมเพลต ห้ามเขียนทับ Cell ที่เป็นสูตร

### 3.3 Workspace Provider & Model Config
- **BR-08 (Workspace Scope):** แอดมินตั้งค่า Provider หลักประจำ Workspace ได้ 2 ตัวเลือกใน MVP คือ `Local CPU` (2-stage OCR: `openthaiocr 2.2.1` + `qwen2.5:3b`) และ `Mock Foundry` (ผ่าน Provider Interface กลางรองรับทั้ง OCR และ Vision เพื่อสลับต่อ Azure AI Foundry / Microsoft Foundry จริงภายหลัง)
- **BR-09 (Switch Behavior):** การเปลี่ยน Provider/Model ของ Workspace มีผลเฉพาะรันใหม่ ไม่กระทบผลรันเก่า หาก Provider ที่เลือกไม่รองรับโหมด (เช่น เลือกโหมด `Vision` บน `Local CPU` ที่ยังไม่มี Vision model) ต้องแจ้งเตือนชัดเจนและไม่อนุญาตให้สั่งรันจนกว่าจะเลือกโหมด/Provider ที่รองรับ
- **BR-10 (Mock Foundry Behavior):** `Mock Foundry` ต้องคืนผลสกัดตาม Field Schema ของ Document Type ได้ครบ พร้อมจำลอง latency และกรณี error ได้ เพื่อใช้ทดสอบการสลับ Provider และ Compare ข้ามโมเดล

### 3.4 Upload & Single-Queue Local CPU
- **BR-11 (File Validation):** รับไฟล์ `PDF`, `JPG`, `JPEG`, `PNG` ขนาดไม่เกิน 20 MB/ไฟล์; PDF สกัดรวม 1 JSON/ไฟล์ โดยบน Local CPU จำกัดไม่เกิน 5 หน้า/ไฟล์ใน MVP เพื่อคุมเวลาและ `num_ctx=4096`
- **BR-12 (Single-Queue Local CPU):** งานที่ใช้ Local CPU ต้องเข้าคิวประมวลผลทีละ **1 งาน (concurrency = 1)** แบบ FIFO เพื่อไม่ให้เครื่อง CPU 4C/8T RAM 16 GB ค้างหรือ OOM
- **BR-13 (Queue Visibility, Timeout & Cancel):**
  - แสดงสถานะและลำดับคิวชัดเจน (เช่น "รอคิวลำดับที่ 2")
  - แยก Timeout ตามขั้น/จำนวนหน้า: OCR 30s/หน้า, LLM 180s/หน้า, Multi-page job 300-600s หากเกินกำหนดเปลี่ยนเป็น `Failed` พร้อมสาเหตุ คืน slot คิวทันที และกด `Retry` ได้
  - ยกเลิกงาน (`Cancel`) ในสถานะ `Queued` ได้ทันที หากอยู่ระหว่าง `Processing` ให้ยกเลิกแบบ best-effort และคืน slot คิว
  - งานที่รันผ่าน `Mock Foundry` ไม่ต้องรอคิวเดียวกับ Local CPU

### 3.5 Review, Compare (2 Modes), Edit & Audit Trail
- **BR-14 (Compare Mode A - Split-View Review/Edit):** แสดงภาพเอกสารต้นฉบับ (ซูม/เลื่อน/สลับหน้า PDF ได้) คู่กับฟอร์มผลสกัดในหน้าจอเดียว ไฮไลต์ฟิลด์ที่ `required` แต่ว่าง หรือชนิดข้อมูลไม่ตรง บันทึกเป็น `Draft` ก่อนกดยืนยันได้
- **BR-15 (Compare Mode B - Cross-Run / Cross-Model Compare):**
  - เอกสาร 1 ชิ้นสั่ง `Re-run` ด้วยโมเดล/Provider อื่น หรือรอบรันใหม่ได้โดยเก็บประวัติครบทุก Run ไม่เขียนทับรันเดิม
  - ผู้ใช้เลือก 2 Run ของเอกสารเดียวกันมาเทียบ Side-by-side ระบบไฮไลต์เฉพาะฟิลด์ที่ค่าต่างกัน พร้อมแสดง metadata (Provider, Model, Mode, ระยะเวลาประมวลผล, เวลารัน)
  - ผู้ใช้เลือกผลลัพธ์สุดท้ายได้ทั้งแบบ "ใช้ทั้งรัน (Promote Run)" หรือ "เลือกทีละฟิลด์ (Pick A / Pick B / แก้เอง)" เพื่อเข้าสู่ขั้นตอน Approve
- **BR-16 (Validation Gate before Commit):** ห้าม Approve / บันทึกลง Dynamic JSON DB / Export Excel หากฟิลด์ `required` ยังว่างหรือข้อมูลไม่ตรงชนิด
- **BR-17 (Audit Trail):** บันทึกทุกเหตุการณ์สำคัญแบบ Append-only ห้ามแก้ไขหรือลบย้อนหลัง ได้แก่ Upload, Run Started/Completed/Failed/Cancelled, Field Edited (ฟิลด์, ค่าเก่า, ค่าใหม่, ผู้แก้/บทบาท, เวลา), Compare Resolved, Approved, Saved to DB, Exported Excel และ Workspace Provider Changed

### 3.6 Edge Cases & Empty/Error States
- **ยังไม่มี Document Type ใน Workspace:** แสดง Empty State พร้อมปุ่มสร้าง Document Type แรก และปิดการอัปโหลดเอกสารชั่วคราว
- **ผลสกัดเสีย/Parse ไม่เข้า Schema:** ไม่ทิ้งผลลัพธ์ ให้ติดสถานะ `Needs Review (Parse Error)` พร้อมแสดงข้อความดิบจากโมเดล เพื่อให้ผู้ใช้แก้เองหรือสั่ง Re-run
- **แก้ไขซ้ำหลัง Commit แล้ว:** บันทึกเป็น Revision ใหม่ใน Audit Trail, อัปเดตบันทึกใน Dynamic JSON DB พร้อมเวอร์ชันใหม่ และติดป้ายแจ้งเตือนว่าไฟล์ Excel ที่เคย Export ไว้ล้าสมัยแล้ว

---

## 4. End-to-End State Flow (Mermaid)

```mermaid
flowchart TD
    U["Uploaded (File Validated)"] --> Q["Queued (Local CPU: Single-Queue FIFO / Mock: Independent)"]
    Q -->|"Cancel"| C["Cancelled"]
    Q -->|"Worker Slot Ready"| P["Processing (Local 2-Stage OCR or Foundry Vision/OCR)"]
    P -->|"Timeout / Provider Error"| F["Failed (Logged + Retryable)"]
    F -->|"Retry / Switch Mode"| Q
    P -->|"Extracted / Parse Warning"| R["Needs Review (Run Stored)"]
    R -->|"Mode A"| SV["Split-View Review & Edit (Image vs Fields)"]
    R -->|"Re-run Another Model/Run"| Q
    R -->|"Mode B (>=2 Runs)"| CMP["Cross-Run / Cross-Model Compare (Diff & Pick)"]
    CMP --> SV
    SV -->|"Save Draft"| SV
    SV -->|"Validation Passed -> Approve"| A["Approved (Revision Locked in Audit Trail)"]
    A -->|"Destination: DB"| DB["Saved to Dynamic JSON Table (SQL Server)"]
    A -->|"Destination: Excel"| EX["Exported Excel (.xlsx via Template)"]
    DB --> H["History & Audit Trail (Re-edit / Re-run / Re-export Allowed)"]
    EX --> H
```

---

## 5. User Stories (Summary)
- **US-01:** Workspace Admin ตั้งค่า Provider (`Local CPU` / `Mock Foundry`) และโมเดล OCR/Vision พร้อมทดสอบการเชื่อมต่อ (Operator อ่านอย่างเดียว)
- **US-02:** Workspace Admin สร้าง/แก้/Archive Document Type & Field Schema พร้อม versioning โดยไม่กระทบเอกสารเก่า
- **US-03:** Workspace Admin ผูกปลายทาง `Dynamic JSON DB` และ/หรืออัปโหลด Excel Template พร้อม Map Single-cell / Row-repeat และตรวจ cell conflict
- **US-04:** Operator อัปโหลดเอกสาร (PDF/JPG/PNG <= 20 MB, Local CPU <= 5 หน้า) เข้าคิว Single-Queue FIFO เห็นตำแหน่งคิว Cancel/Retry ได้
- **US-05:** Operator ตรวจแก้แบบ Split-View (Compare Mode A), Save Draft, รองรับ Raw Output Fallback เมื่อ Parse Error
- **US-06:** Operator สั่ง Re-run ด้วยโมเดล/Provider อื่น และเทียบผล Side-by-side (Compare Mode B) เลือก Pick A / Pick B / Promote Run
- **US-07:** Operator Approve หลังผ่าน Validation เพื่อบันทึกลง Dynamic JSON DB (idempotent) และ Export Excel `.xlsx` คงรูปแบบ/สูตรเดิม
- **US-08:** ตรวจสอบ History & Append-only Audit Trail ย้อนหลังได้ครบทุกเหตุการณ์

---

## 6. Handoff Block
- **Key Entities:** `Workspace`, `WorkspaceProviderConfig`, `DocumentType`, `DocumentTypeVersion`, `OutputDestinationConfig`, `ExcelTemplate`, `Document`, `ProcessingQueueItem`, `ExtractionRun`, `DocumentRevision`, `DynamicJsonRecord`, `AuditEvent`
- **Core Screens (Vela):** (1) Workspace Provider Settings + Role Switcher (2) Document Type & Destination Builder (3) Upload & Queue Dashboard (4) Split-View Review & Edit (5) Cross-Run / Cross-Model Compare (6) History & Audit Timeline
- **Business Events (Prism):** `document_uploaded`, `job_queued`, `job_started`, `job_completed`, `job_failed`, `job_cancelled`, `field_edited`, `compare_opened`, `compare_resolved`, `document_approved`, `json_db_saved`, `excel_exported`, `provider_switched`
