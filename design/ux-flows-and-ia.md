# UX/UI Flows, Information Architecture & Design System
## Customizable Document OCR Platform (MVP)

> **Owner:** Vela (Principal Product Designer & Design Engineer)
> **Status:** Ready for Phase 2.3 Review & Phase 3 Handoff to Loom
> **Target Stack:** Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui
> **References:** `docs/01-prd.md`, `docs/02-local-ai-benchmark.md`
> **Interactive Prototype:** `design/prototype/index.html`

---

## 1. แนวคิด UX หลัก (Core UX Principles)

งานสกัดข้อมูลจากเอกสาร (ใบกำกับภาษี นามบัตร ใบสั่งซื้อ) ไม่ใช่แชตบอตทั่วไป แต่เป็น **เครื่องมือปฏิบัติการที่ต้องตรวจสอบย้อนกลับได้ 100%** จึงยึด 4 หลักการต่อไปนี้:

1. **ซื่อสัตย์ต่อเวลารอของ Local CPU (Transparent Latency):** จากผล Benchmark จริง Local CPU ใช้เวลา `~2.1s/หน้า` สำหรับ `openthaiocr 2.2.1` และ `~60-85s/หน้า` สำหรับ `qwen2.5:3b` (3-5 หน้าใช้ `~2.3-3.2 นาที`) UI ห้ามแสดง Spinner หมุนเงียบๆ แต่ต้องแสดง **คิวเดี่ยว FIFO**, **ขั้นตอนย่อย 2-Stage (OCR -> LLM)**, **เวลาที่ผ่านไปเทียบเวลาคาดการณ์** และ **สิทธิ์ Cancel / Retry** ชัดเจน
2. **เห็นต้นฉบับคู่ข้อมูลเสมอ (Evidence-First Review):** หน้าตรวจสอบต้องเปิดเอกสารซ้ายและฟอร์มขวาคู่กัน พร้อมซูม/เลื่อน/เปลี่ยนหน้า PDF และไฮไลต์ช่องที่ `required` ว่างหรือผิดชนิดก่อนอนุญาตให้ Commit
3. **กันพลาดก่อนพัง (Preventive Guardrails):**
   - บล็อกโหมด `Vision` ทันทีหาก Workspace ใช้ `Local CPU` (BR-09)
   - บล็อกไฟล์ `> 20 MB` หรือ PDF `> 5 หน้า` บน Local CPU ตั้งแต่หน้าอัปโหลด (BR-11)
   - ตรวจตำแหน่ง Cell ซ้ำและการทับ Cell สูตรใน Excel Template ก่อนบันทึก (BR-07)
   - ปิดปุ่ม `Approve & Save` และ `Export Excel` จนกว่า Validation ผ่านครบ (BR-16)
4. **สิทธิ์ชัดเจนผ่าน Role Switcher (Honest RBAC Shell):** ใน MVP ใช้ **Workspace & Role Switcher** บนแถบหัวเว็บ (`Workspace Admin`, `Operator / Reviewer`, `Viewer / Auditor`) โดยปรับการมองเห็น/การปิดปุ่มพร้อมป้ายบอกเหตุผลทุกหน้า ไม่ซ่อนแบบงงหรือปล่อยให้กดแล้ว Error ทีหลัง

---

## 2. Information Architecture (IA) & Navigation

### 2.1 Sitemap & Next.js App Router Mapping

```mermaid
flowchart TD
    Shell["App Shell: Left Sidebar + Top Context Bar (Workspace / Role / Provider / Queue Pill)"]
    Shell --> Q["/queue : อัปโหลดและคิวงาน (Default Landing)"]
    Shell --> DT["/document-types : ประเภทเอกสาร & ปลายทาง (Admin Edit / Read-only)"]
    Shell --> PS["/settings/providers : ตั้งค่า Provider & Model (Admin Edit / Read-only)"]
    Shell --> H["/history : ประวัติเอกสารและ Audit Log ระดับ Workspace"]

    Q -->|"คลิกเอกสารที่สกัดแล้ว"| REV["/documents/[id]/review : Split-View Review & Edit (Mode A)"]
    REV -->|"เทียบ >= 2 Runs"| CMP["/documents/[id]/compare : Cross-Run / Cross-Model Compare (Mode B)"]
    REV -->|"ดูประวัติเอกสารนี้"| DH["/documents/[id]/history : ประวัติรันและ Audit Timeline"]
    CMP -->|"Pick / Promote กลับไปตรวจ"| REV
```

### 2.2 Global App Shell Layout
- **Top Context Bar (สูง `56px`, sticky):**
  - ซ้าย: ชื่อแอป + **Workspace Switcher** (`Select`)
  - กลาง/ขวา: **Active Provider Status Pill** (แสดง `Local CPU · 2-Stage OCR` หรือ `Mock Foundry · OCR + Vision` + จุดสถานะเขียว/เหลือง/แดง), **Live Queue Pill** (เช่น `กำลังทำ 1 · รอคิว 2` กดกระโดดไป `/queue`), และ **Role Switcher** (`Workspace Admin` | `Operator / Reviewer` | `Viewer / Auditor`) ที่มีสีป้ายต่างกันชัดเพื่อไม่ให้ผู้ใช้ลืมบทบาทปัจจุบัน
- **Left Sidebar (กว้าง `240px` บน Desktop, พับเป็น Drawer/Sheet บน Mobile `<1024px`):**
  - กลุ่มปฏิบัติการ: `อัปโหลดและคิวงาน`, `ตรวจและแก้ไข (Mode A)`, `เทียบผลข้ามรัน (Mode B)`, `ประวัติและ Audit`
  - กลุ่มตั้งค่า Workspace: `ประเภทเอกสาร & ปลายทาง`, `ตั้งค่า Provider` (ติดไอคอนแม่กุญแจ `Read-only` เมื่อไม่ได้อยู่บทบาท `Workspace Admin`)

---

## 3. End-to-End User Flows

### 3.1 Flow A: การตั้งค่าเริ่มต้น & สร้าง Document Type (BR-01 ถึง BR-07)

```mermaid
flowchart LR
    E["Empty State: ยังไม่มี Document Type"] -->|"Admin กดสร้าง"| C["กำหนดชื่อ + โหมดเริ่มต้น (OCR/Vision)"]
    C --> S["เพิ่ม Field Schema (string/number/date/boolean/line_items)"]
    S --> D{"เลือกปลายทาง >= 1 แบบ"}
    D -->|"Dynamic JSON DB"| DB["เปิดบันทึก SQL Server (เฉพาะ Approved)"]
    D -->|"Excel Template"| EX["อัปโหลด .xlsx <= 10MB + Map Single-cell / Row-repeat"]
    EX --> V{"ตรวจ Cell ซ้ำ / ทับสูตร / Key ถูกต้อง"}
    V -->|"พบ Conflict"| ERR["แสดง Error รายแถว + ล็อกปุ่มบันทึก"]
    V -->|"ผ่าน"| SAVE["บันทึกเป็น Version ใหม่ -> เปิดรับอัปโหลด"]
```

- **กฎ Versioning & Archive (BR-04):** หาก Document Type มีเอกสารใช้งานแล้ว ปุ่มลบจะถูกแทนที่ด้วยปุ่ม **Archive** และการแก้ไข Schema จะบันทึกเป็นเวอร์ชันใหม่ (`v2 -> v3`) โดยไม่กระทบงานเก่า

### 3.2 Flow B: อัปโหลดเอกสารและคิวเดี่ยว Local CPU FIFO (BR-11 ถึง BR-13)

```mermaid
flowchart TD
    UP["เลือกไฟล์ PDF/JPG/PNG + Document Type + Mode"] --> VAL{"ตรวจไฟล์ & โหมด"}
    VAL -->|"ไฟล์ > 20MB / นามสกุลผิด"| E1["แจ้ง Error ทันทีก่อนอัปโหลด"]
    VAL -->|"Local CPU + PDF > 5 หน้า"| E2["แจ้งเกินโควต้า 5 หน้า พร้อมทางเลือกสลับ Mock Foundry"]
    VAL -->|"Local CPU + Vision"| E3["บล็อกการรัน (BR-09) แนะนำเปลี่ยนเป็น OCR หรือ Mock Foundry"]
    VAL -->|"ผ่าน"| Q{"เลือกคิวตาม Provider"}
    Q -->|"Local CPU"| LQ["Single-Queue FIFO (Concurrency = 1) แสดง #1, #2"]
    Q -->|"Mock Foundry"| MQ["Independent Queue (ไม่รอ Local CPU)"]
    LQ --> ST1["Stage 1: OpenThaiOCR 2.2.1 (~2.1s/หน้า, Timeout 30s/หน้า)"]
    ST1 --> ST2["Stage 2: Qwen2.5:3b JSON (~60-85s/หน้า, Timeout 180s/หน้า)"]
    ST2 -->|"สำเร็จ"| REV["สถานะ Needs Review -> เปิด Mode A"]
    ST2 -->|"JSON เสีย"| PE["Needs Review (Parse Error) -> แสดง Raw Output Fallback"]
    ST2 -->|"Timeout / Error"| FL["Failed + คืน Slot คิวทันที -> ปุ่ม Retry / สลับ Provider"]
```

### 3.3 Flow C: Review, Compare (Mode A & B), Commit และ Stale Export (BR-14 ถึง BR-17)

1. **Compare Mode A (`/documents/[id]/review`):**
   - ซ้าย 50%: Document Viewer รองรับ Zoom (`50%-200%`), Fit, Pan, เปลี่ยนหน้า PDF (`1 / N`) และเน้นกรอบตำแหน่งข้อมูลอ้างอิงเมื่อคลิกฟิลด์ฝั่งขวา
   - ขวา 50%: แท็บ `แบบฟอร์มแก้ไข` | `JSON Preview` | `Raw Output` (เปิดเตือนอัตโนมัติหาก Parse Error)
   - Validation Gate: นับจำนวนฟิลด์ `required` ที่ว่างหรือผิดชนิดด้านบน ปุ่ม `Approve & Save` ปิดจนกว่าจะแก้ครบ ปุ่ม `Save Draft` กดได้เสมอ
2. **Compare Mode B (`/documents/[id]/compare`):**
   - สั่ง `Re-run` จากหน้า Review เพื่อรันด้วย Provider/Model อื่น (เช่น Local CPU vs Mock Foundry) โดยเก็บเป็น Run ใหม่ไม่ทับของเดิม
   - เลือก `Run A` เทียบ `Run B` แสดงแถบ Metadata (Provider, Model, Mode, Duration) และเปิดสวิตช์ **แสดงเฉพาะฟิลด์ที่ต่าง**
   - เลือกค่าได้ 2 แบบ: ระดับฟิลด์ (`Pick A`, `Pick B`, หรือพิมพ์แก้เอง) หรือระดับรัน (`Promote Run A / B`) แล้วส่งผลกลับเข้าหน้า Review เพื่อกด Approve
3. **Commit & Post-Commit Edit:**
   - เมื่อกด `Approve & Save`: ล็อก Revision ลง Audit Trail + บันทึก Dynamic JSON DB (idempotent) + เปิดปุ่ม `Export Excel (.xlsx)`
   - หากมีการแก้ไขซ้ำหลัง Export ไปแล้ว: สร้าง Revision ใหม่, อัปเดต JSON DB และติดป้ายเตือนสีส้มชัดเจนว่า **ไฟล์ Excel ที่เคย Export ไว้ล้าสมัยแล้ว (Stale Export)** พร้อมปุ่ม Export เวอร์ชันล่าสุด

---

## 4. Design System Tokens & Tailwind / shadcn/ui Mapping

ออกแบบเป็น **Daylight Operations Theme** สะอาด ลดความล้าสายตาสำหรับคนที่นั่งตรวจเอกสารวันละหลายชั่วโมง และผ่าน **WCAG AA contrast (>= 4.5:1 สำหรับข้อความ, >= 3:1 สำหรับกรอบและไอคอน)**

### 4.1 Color Tokens (`globals.css` / CSS Variables)

| Token | Hex Value | Contrast on White / Surface | การใช้งาน |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F8FAFC` (`slate-50`) | พื้นหลังแอปหลัก | พื้นหลังพื้นที่ทำงาน |
| `--bg-surface` | `#FFFFFF` | การ์ดและแผงควบคุม | พื้นหลัง Card, Table, Form |
| `--bg-subtle` | `#F1F5F9` (`slate-100`) | แถบหัวตาราง / Viewer bg | พื้นหลัง Document Viewer และแถบรอง |
| `--border-default` | `#CBD5E1` (`slate-300`) | `>= 1.6:1` (divider) / `#94A3B8` สำหรับ Input border (`>= 3:1`) | เส้นแบ่งและขอบ Input |
| `--text-primary` | `#0F172A` (`slate-900`) | `17.4:1` (AAA) | หัวข้อและค่าข้อมูลหลัก |
| `--text-secondary` | `#475569` (`slate-600`) | `7.6:1` (AAA) | คำอธิบาย Label และ Metadata |
| `--text-muted` | `#64748B` (`slate-500`) | `4.8:1` (AA) | Timestamp และข้อความช่วย |
| `--brand-primary` | `#1D4ED8` (`blue-700`) | `6.7:1` (AA+) | Primary CTA, Active Nav, Focus Ring |
| `--brand-soft` | `#EFF6FF` (`blue-50`) | คู่กับ `#1E40AF` (`8.5:1`) | Highlight แถวที่เลือก / Pick badge |
| `--status-success` | `#047857` (`emerald-700`) | `5.5:1` (AA) | Approved, Connected, Validated |
| `--status-warning` | `#B45309` (`amber-700`) | `5.0:1` (AA) | Queued, Parse Warning, Stale Excel, Diff |
| `--status-danger` | `#BE123C` (`rose-700`) | `6.4:1` (AA) | Failed, Required Missing, Cell Conflict, Vision Blocked |
| `--status-info` | `#6D28D9` (`violet-700`) | `7.3:1` (AA+) | Mock Foundry Badge / Compare Mode B |

### 4.2 Typography & Layout Scale
- **Font UI:** `'Noto Sans Thai', 'Inter', system-ui, sans-serif` (รองรับสระ-วรรณยุกต์ภาษาไทยไม่ซ้อนทับด้วย `line-height: 1.55`)
- **Font Mono:** `'JetBrains Mono', ui-monospace, monospace` ใช้กับ `field_key`, Excel cell (`B2`, `A10:D10`), JSON, Run ID และตัวเลขเวลา (`font-variant-numeric: tabular-nums`)
- **Type Scale:** Page Title `20px / 600`, Section Title `15px / 600`, Body & Input `14px / 400`, Table/Meta `12.5px / 500`, Micro Badge `11.5px / 600`
- **Radius:** Card `10px` (`rounded-lg`), Input/Button `8px` (`rounded-md`), Badge/Pill `9999px` (`rounded-full`)
- **Breakpoints:**
  - Desktop `>= 1280px`: Sidebar 240px + Split-View 50/50 (`ResizablePanelGroup`)
  - Tablet `1024px - 1279px`: Sidebar พับได้ + Split-View 45/55
  - Mobile `< 1024px`: Sidebar เป็น `Sheet`, Split-View เปลี่ยนเป็น Tab สลับ `ภาพเอกสาร` / `ฟอร์มแก้ไข` (ไม่บีบคอลัมน์จนอ่านไม่ได้)

### 4.3 shadcn/ui Component Mapping สำหรับ Loom (เฟส 3)

| ส่วนประกอบ UI | shadcn/ui Primitive | หมายเหตุการใช้งาน |
| :--- | :--- | :--- |
| Topbar Role & Workspace Switcher | `Select` + `Badge` | เก็บค่าใน Context + ส่ง Header `X-Workspace-Id`, `X-User-Role` |
| Queue Pipeline & Jobs Table | `Card`, `Progress`, `Table`, `Badge`, `Button` | Poll ทุก 2-3s หรือใช้ SSE เฉพาะตอนมีงาน `Queued`/`Processing` |
| Split-View Mode A | `ResizablePanelGroup`, `Tabs`, `ScrollArea`, `Input`, `Alert` | ใช้ `react-hook-form` + `zod` dynamic schema จาก `DocumentTypeVersion` |
| Cross-Run Compare Mode B | `Select`, `Switch`, `Table`, `RadioGroup`, `Button` | คำนวณ diff ฝั่ง client จาก `runA.payload` และ `runB.payload` |
| Document Type & Excel Mapping | `Card`, `Table`, `Switch`, `Dialog`, `Alert` | ตรวจ Cell Regex + Conflict + Formula cell warning แบบ real-time |
| Audit Timeline | `Tabs`, `Input`, `Badge`, `Separator`, `ScrollArea` | แสดง Diff Old/New ด้วย `<del>` และ `<ins>` พร้อมสี semantic |
| Action Confirmations & Feedback | `AlertDialog`, `Sonner (Toast)` | ใช้ `AlertDialog` เฉพาะ Archive, Cancel Processing, Promote Run |

---

## 5. State Coverage Matrix (6 หน้าจอหลัก)

| หน้าจอ | Normal / Happy Path | Empty State | Loading / Processing | Error / Conflict / Edge State | Role Restriction (Operator / Viewer) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Provider Settings** | เลือก Local CPU หรือ Mock Foundry + Test Connection ผ่าน | ยังไม่เคยทดสอบการเชื่อมต่อ (แสดงป้าย `ยังไม่ทดสอบ`) | กำลังทดสอบ Endpoint (Spinner ในปุ่ม + disable form) | เลือก `Vision` บน `Local CPU` -> **Blocking Alert**; Endpoint ล่ม -> แจ้งสาเหตุและวิธีแก้ | Operator & Viewer: **Read-only Banner**, ปิดปุ่มบันทึก/สลับ Provider |
| **2. Document Type & Destination** | สร้าง/แก้ Schema + เปิด DB & Excel + Map Cell ผ่าน | **Empty State** + ปุ่มสร้างประเภทแรก (ล็อกการอัปโหลดชั่วคราว) | Skeleton ตาราง Schema ขณะโหลด | **Cell ชนกัน** (`B2` ซ้ำ), **ทับ Cell สูตร** (`D15`), `field_key` ซ้ำ, ไฟล์เทมเพลต > 10MB, พยายามลบ Type ที่มีเอกสาร -> บังคับ **Archive** | Operator & Viewer: **Read-only**, ซ่อนปุ่มสร้าง/แก้ไข/Archive |
| **3. Upload & Queue** | อัปโหลดไฟล์เข้า Single-Queue FIFO / Mock Queue | ไม่มีงานในคิว (แสดง Dropzone เด่น + คำแนะนำ) | **2-Stage Progress**: OCR (~2s) -> LLM (~60-85s) + Elapsed Timer + ลำดับคิว `#1, #2` | ไฟล์ > 20MB, PDF > 5 หน้าบน Local CPU, Timeout (>180s) -> สถานะ `Failed` + ปุ่ม `Retry` / สลับ Provider | Operator: Cancel ได้เฉพาะงานตนเอง; Viewer: ปิด Upload & Cancel ดูได้อย่างเดียว |
| **4. Split-View Review (Mode A)** | ซ้ายดูภาพเอกสาร (Zoom/Pan/Page) ขวาแก้ฟิลด์ -> Approve & Export | ยังไม่ได้เลือกเอกสาร (แสดงลิงก์กลับหน้าคิว) | Skeleton Viewer + Form ขณะดึง Run | ฟิลด์ `required` ว่าง/ผิดชนิด -> ล็อก Approve; **Parse Error** -> เปิด Raw Output Fallback; **แก้หลัง Commit** -> แถบเตือน **Excel ล้าสมัย** | Viewer: ฟอร์มเป็น Read-only, ปิด Save/Approve/Re-run, เปิดเฉพาะปุ่มดาวน์โหลด Excel ที่ Approved แล้ว |
| **5. Cross-Run Compare (Mode B)** | เทียบ Run A vs Run B, ไฮไลต์เฉพาะฟิลด์ที่ต่าง, Pick A/B หรือ Promote | มีแค่ 1 Run -> แสดง Empty Compare พร้อมปุ่ม `สั่ง Re-run ด้วยโมเดลอื่น` | โหลดคู่ Run payload | โครงสร้าง Schema ต่างเวอร์ชัน (แสดงป้ายเตือนเทียบตาม key ที่ตรงกัน) | Viewer: ดู Diff ได้อย่างเดียว ปิดปุ่ม Pick A/B และ Promote |
| **6. History & Audit Timeline** | รายการ Run ทั้งหมด + Timeline Diff (เก่า -> ใหม่, ผู้แก้, เวลา) | ยังไม่มีประวัติการแก้ไข (แสดงเฉพาะเหตุการณ์ Upload) | Skeleton Timeline | Filter ไม่พบรายการ -> ปุ่ม `ล้างตัวกรอง` | ทุก Role ดูได้ครบ (Append-only ห้ามแก้ไขหรือลบทุกบทบาทรวมถึง Admin) |

---

## 6. Accessibility (WCAG AA) & Keyboard Ergonomics

- **Contrast & Non-Color Cues:** ทุกสถานะห้ามใช้สีอย่างเดียว ต้องมีไอคอน + ข้อความชัดเจน (เช่น `✗ ต้องกรอก`, `⚠ Excel ล้าสมัย`, `● กำลังทำ Stage 2`) และทุกคู่สีผ่าน `>= 4.5:1`
- **Focus Management:** ใช้ `focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2` บนทุกปุ่ม, Input, Select และ Tab
- **Screen Reader & Live Regions:**
  - แถบสถานะคิวที่อัปเดตอัตโนมัติและ Toast ใช้ `aria-live="polite"`
  - ข้อความ Validation Error ผูกกับช่องกรอกด้วย `aria-invalid="true"` และ `aria-describedby`
  - ตาราง Diff ใช้ `<del>` และ `<ins>` พร้อมข้อความบอก `ค่าเดิม` / `ค่าใหม่`
- **Keyboard Shortcuts (แนะนำสำหรับหน้า Review Mode A):**
  - `[` / `]` : เปลี่ยนหน้าเอกสารก่อนหน้า / ถัดไป
  - `+` / `-` / `0` : ซูมเข้า / ซูมออก / รีเซ็ต 100%
  - `Ctrl + S` : Save Draft
  - `Ctrl + Enter` : Approve & Save (ทำงานเฉพาะเมื่อ Validation ผ่าน)

---

## 7. จุดเฝ้าระวังสำหรับ Loom ในเฟส 3 (Frontend Engineering Handoff)

1. **ห้ามรอผล OCR/LLM ใน HTTP Request เดียว:** POST `/api/documents/{id}/runs` ต้องตอบ `202 Accepted` ทันที แล้วให้หน้า Queue และ Review ใช้ polling ทุก 2-3 วินาที (หรือ SSE) พร้อมแสดงเวลาที่รันไปแล้ว (`elapsedSeconds`) และขั้นตอนปัจจุบัน (`OCR` vs `LLM`) เพื่อรองรับเวลารอ 60-85 วินาทีต่อหน้าโดยไม่ทำให้ผู้ใช้เข้าใจว่าเว็บค้าง
2. **อัปเดต Provider ไม่กระทบงานเก่า:** หน้า Review/Compare ต้องอ่าน Metadata ของ Provider/Model จากตัว `ExtractionRun` เสมอ ไม่ใช่ดึงค่าปัจจุบันของ Workspace มาแสดงแทน
3. **Excel Cell & Formula Guard:** ตรวจสอบรูปแบบ Cell ฝั่ง Client ก่อนส่ง (`^[A-Z]{1,3}[1-9][0-9]*$` สำหรับ Single-cell และ `^[A-Z]{1,3}[1-9][0-9]*:[A-Z]{1,3}[1-9][0-9]*$` สำหรับ Row-repeat) และรับรายการ `formulaCells[]` จาก Backend ตอนอัปโหลดไฟล์ `.xlsx` มาเตือนผู้ใช้ไม่ให้ Map ทับสูตร
4. **Role Switcher State Consistency:** เมื่อผู้ใช้เปลี่ยน Role ใน Topbar ให้เคลียร์หรือรีเฟรช action state ในหน้าปัจจุบันทันที (เช่น ปิด edit mode ที่เปิดค้างอยู่เมื่อสลับเป็น `Viewer / Auditor`) และส่ง Header บทบาทตรงกับที่ Backend ตรวจ
5. **ตรวจสอบสิทธิ์การยกเลิกคิว:** ปุ่ม `Cancel` ในหน้า Queue ต้องเช็กทั้ง `role` และ `createdByUserId` (`Admin` ยกเลิกได้ทุกงาน, `Operator` ยกเลิกได้เฉพาะงานตนเอง, `Viewer` ซ่อน/ปิด)
6. **Raw Output Fallback ต้องคัดลอกได้ง่าย:** เมื่อ `parseStatus === "PARSE_ERROR"` ให้แสดง Raw Text จากโมเดลในกล่อง `monospace` ที่คัดลอกได้คู่กับฟอร์มว่าง/บางส่วน เพื่อให้ Operator แก้ลงฟอร์มหรือกด Re-run ได้ทันทีโดยข้อมูลไม่หาย
