# Handoff to Loom (Phase 3.3 - 6 Core UI Screens)

เอกสารส่งต่อจาก Forge (Phase 3.1) สำหรับการพัฒนา 6 หน้าจอธุรกิจบน `apps/web` โดยไม่ต้องแก้โครงสร้างฐานของ Foundation, Contracts หรือ API Client

---

## 1. Ownership Boundaries (แบ่งเขตไฟล์ชัดเจน)

### ไฟล์ที่ Loom (3.3) เป็นเจ้าของและแก้/สร้างได้เต็มที่
- **6 Route Pages (แทนที่ `ScreenScaffold` ด้วยหน้าจอจริง):**
  1. `apps/web/src/app/settings/providers/page.tsx` (Screen 1: Workspace Provider Settings)
  2. `apps/web/src/app/document-types/page.tsx` (Screen 2: Document Types, Schema & Excel Mapping Builder)
  3. `apps/web/src/app/queue/page.tsx` (Screen 3: Upload & Dual-Lane Queue Dashboard)
  4. `apps/web/src/app/documents/[id]/review/page.tsx` (Screen 4: Split-View Review & Edit Mode A)
  5. `apps/web/src/app/documents/[id]/compare/page.tsx` (Screen 5: Cross-Run / Cross-Model Compare Mode B)
  6. `apps/web/src/app/history/page.tsx` และ `apps/web/src/app/documents/[id]/history/page.tsx` (Screen 6: Workspace & Document History + Audit Timeline)
- **Feature Components ของ Loom:** สร้างใต้ `apps/web/src/features/<screen>/` (เช่น `features/queue/`, `features/review/`, `features/compare/`, `features/document-types/`, `features/providers/`, `features/history/`)

### ไฟล์ฐานที่ Forge วางไว้ (ใช้ผ่าน Import ไม่ต้องรื้อโครง)
- **Design Tokens:** `apps/web/src/app/globals.css` (ครบทุกตัวแปรจาก `design/ux-flows-and-ia.md`: `--bg-canvas`, `--brand-primary`, `--status-success/warning/danger/info`, Tailwind utility `bg-canvas`, `bg-surface`, `text-status-danger` ฯลฯ)
- **shadcn/ui Primitives (`apps/web/src/components/ui/`):** `button`, `badge`, `card`, `input`, `textarea`, `label`, `separator`, `alert`, `switch`, `table`, `tabs`, `select`, `dialog`, `alert-dialog`, `sheet`, `scroll-area`, `progress`, `radio-group`, `skeleton`, `sonner`
- **Global Shell & Context:** `apps/web/src/components/shell/app-shell.tsx`, `apps/web/src/providers/workspace-context.tsx`
- **Strict TypeScript Contracts (`zero-any`):** `apps/web/src/lib/contracts/` (import จาก `@/lib/contracts`)
- **API Client + SSE + Mock Adapter:** `apps/web/src/lib/api/` (import จาก `@/lib/api`)

---

## 2. วิธีเรียกใช้ `useWorkspace()`, `DocOcrApiClient` และ Mock Mode

```tsx
"use client";

import { useWorkspace } from "@/providers/workspace-context";
import { isDocOcrApiError, SYSTEM_LIMITS } from "@/lib/contracts";
import { validateExtractedData, validateExcelMapping } from "@/lib/api";

export function ExampleFeature() {
  const {
    apiClient,          // MockDocOcrApiClient (default) หรือ LiveDocOcrApiClient ตาม NEXT_PUBLIC_API_MODE
    apiMode,            // "mock" | "live"
    actorContext,       // { workspaceId, actorRole, actorId } -> ส่งให้ทุก method ของ apiClient
    providerConfig,     // WorkspaceProviderConfigDto ปัจจุบัน
    queueSummary,       // { processingCount, queuedCount, transport: "sse" | "polling" }
    canManageWorkspace, // true เฉพาะ WORKSPACE_ADMIN
    canOperateDocuments,// true สำหรับ WORKSPACE_ADMIN | OPERATOR
    isReadOnlyViewer,   // true เฉพาะ VIEWER
    canCancelJob,       // (requestedByActor: string) => boolean
    refreshWorkspaceState, // เรียกหลังอัปเดต Provider Config หรือสร้าง Workspace ใหม่
  } = useWorkspace();

  // ตัวอย่างเรียก API พร้อม Idempotency-Key และจัดการ ProblemDetails
  async function handleApprove(docId: string, rowVersion: string) {
    try {
      await apiClient.approveDocument(
        actorContext,
        docId,
        { data: {}, rowVersion, commitDbIfEnabled: true },
        { idempotencyKey: crypto.randomUUID() }
      );
    } catch (err) {
      if (isDocOcrApiError(err)) {
        // err.problem.errorCode, err.problem.detail, err.problem.errors
      }
    }
  }
}
```

---

## 3. จุดสำคัญที่ Mock Adapter รองรับให้ทดสอบได้ทันที (`NEXT_PUBLIC_API_MODE=mock`)

1. **Seed ตรงกับ `db/migrations/002_seed_dev.sql`:**
   - Workspace: `default-workspace` (`11111111-1111-1111-1111-111111111111`)
   - Document Types: `นามบัตร` (`22222222-2222-2222-2222-222222222201`), `ใบเสร็จ` (`22222222-2222-2222-2222-222222222202`)
2. **Sample Documents พร้อมเทสครบทุก Edge Case:**
   - `55555555-5555-5555-5555-555555555501` (`receipt-siam-office-2026-12.pdf`): มี 2 Runs (`LOCAL_CPU OCR` vs `MOCK_FOUNDRY VISION`) สำหรับเทส Compare Mode B ทันที
   - `55555555-5555-5555-5555-555555555502` (`card-somchai-tech.png`): สถานะ `APPROVED` + มี Dynamic JSON DB record แล้ว
   - `55555555-5555-5555-5555-555555555503` (`receipt-blur-scan.jpg`): สถานะ `PARSE_ERROR` พร้อม `rawOcrText` และ `rawModelOutput` สำหรับเทส Raw Output Fallback
3. **Business Rules บังคับจริงใน Mock Adapter:**
   - `LOCAL_CPU + VISION` -> `422 PROVIDER_MODE_UNSUPPORTED` (BR-09)
   - อัปโหลดไฟล์ PDF ที่ชื่อมี `6pages` บน `LOCAL_CPU` -> `422 LOCAL_CPU_PAGE_LIMIT_EXCEEDED` (BR-11)
   - Excel Mapping ทับเซลล์สูตร (`D15`, `E20`, `B10`) -> `422 EXCEL_FORMULA_CELL_PROTECTED` (BR-07)
   - `fetchDocumentFile()` คืน `Blob` (ห้ามใส่ `<img src="/api/v1/documents/{id}/file">` ตรงๆ เพราะส่ง custom headers ไม่ได้ ให้ใช้ `URL.createObjectURL(file.blob)` และ revoke เมื่อ unmount)
   - SSE stream (`apiClient.subscribeJobStream`) ทำงานผ่าน `fetch()` ReadableStream + fallback polling 4s อัตโนมัติเมื่อสลับเป็น `NEXT_PUBLIC_API_MODE=live`

---

## 4. คำสั่งตรวจสอบก่อนส่งมอบงานของ Loom
```powershell
cd C:\Users\PC\OpenBot\Shared\doc-ocr\apps\web
npm run typecheck
npm run lint
npm run build
```
> กฎเหล็ก: Zero `any` (`@typescript-eslint/no-explicit-any: error`), ห้ามใช้ `new EventSource()`, และต้องใช้ `useWorkspace()` แทนการฮาร์ดโค้ด role/workspace header
