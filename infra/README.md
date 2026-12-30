# Local Dev Infrastructure Runbook: Customizable Document OCR Platform (MVP)

คู่มือจัดการ Local Infrastructure สำหรับโปรเจกต์ `doc-ocr` ภายใต้ข้อจำกัดเครื่องจริง **Windows 11 Pro, CPU 4C/8T (i7-1185G7), RAM 16 GB Single-Channel (Free RAM ~4.5-5.9 GB)**

---

## 1. Topology และงบประมาณ RAM (16 GB Guardrail)

| Component | Runtime | Bind / Port | RAM Budget | หมายเหตุ |
| :--- | :--- | :--- | :--- | :--- |
| SQL Server | External LAN/Local Server (`clo.com`, optional Docker `--profile local-sqlserver`) | `clo.com:1433` | `0 MB` บนเครื่อง Dev (ถ้าใช้ Docker fallback: Container `2,048 MB`, SQL `1,536 MB`) | ค่าเริ่มต้นชี้ไปที่ `clo.com,1433` ใน `.env` ไม่ต้องสตาร์ต SQL Server ในเครื่อง |
| Local OCR Worker | Host Python 3.12 (`uv`) + FastAPI + `openthaiocr 2.2.1` (OpenVINO `threads=4`) + `pypdfium2` | `127.0.0.1:8001` (`host.docker.internal:8001`) | `~115 MB` idle / `431 MB` peak | บังคับ single worker (`--workers 1` เท่านั้น) |
| Local LLM Server | Host portable `llama-server` (`qwen2.5-3b-instruct-q4_k_m.gguf`) | `127.0.0.1:8080/v1` (`host.docker.internal:8080/v1`) | `0 MB` unloaded / `~3,396 MB` peak | ใช้ `-np 1 -c 4096 -t 4` และปิดตัวเองหลัง idle 60s เพื่อคืน ~3.4 GB RAM |
| Core API (Phase 3) | `.NET 10` (`apps/api`, default via Docker `--profile dotnet-sdk`) | `127.0.0.1:5000` | `~150-250 MB` | ค่าเริ่มต้นใช้ `LOCAL_LLM_LIFECYCLE_MODE=External` เชื่อม host AI ผ่าน `host.docker.internal`; Host `.NET 10` รองรับ `ManagedOnDemand` |
| Web UI (Phase 3) | Next.js (`apps/web`, Host Node.js 24 หรือ `--profile web`) | `127.0.0.1:3060` | `~250-400 MB` | ห้ามส่ง backend secret เข้า `NEXT_PUBLIC_*` (รองรับ `NEXT_PUBLIC_API_MODE=mock\|live`) |

> **กฎคุม RAM:** ห้ามรัน OCR peak พร้อม LLM และห้ามปลดล็อก `max server memory` เกิน `1536 MB` บนเครื่อง 16 GB

---

## 2. Preflight Check และ OS Prerequisites (ต้องทำโดยผู้ใช้)

รันสคริปต์ตรวจสภาพเครื่องก่อนเริ่มงานทุกครั้ง (read-only ไม่แก้ค่า OS):

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\scripts\preflight.ps1
```

### สิ่งที่ผู้ใช้ต้องเปิด/ติดตั้งเองระดับ OS Admin (Bastion ไม่รันแทน):
1. **Windows Virtual Machine Platform + WSL2 (จำเป็นเพื่อให้ Docker Desktop รัน Linux Container ได้):**
   - เปิด PowerShell แบบ **Run as Administrator**:
     ```powershell
     wsl --install --no-distribution
     ```
   - หรือเปิดใน *Turn Windows features on or off*: ติ๊ก `Virtual Machine Platform` และ `Windows Subsystem for Linux`
   - **Reboot เครื่อง 1 ครั้ง** แล้วเปิด Docker Desktop ให้ขึ้นสถานะ `Running`
2. **Microsoft Visual C++ Redistributable 2015-2022 x64 (เวอร์ชัน >= 14.40):**
   - OpenVINO ใช้งานได้บนเครื่องเดิม แต่ ONNX Runtime จะ crash (`0xC0000005`) หาก `msvcp140.dll` เก่ากว่า `14.40` หรือไม่มี `vcruntime140_1.dll`
   - เปิด PowerShell แบบ **Run as Administrator** แล้วรัน:
     ```powershell
     winget install Microsoft.VCRedist.2015+.x64
     ```
     หรือดาวน์โหลดจาก `https://aka.ms/vs/17/release/vc_redist.x64.exe`
3. **.NET 10 SDK (สำหรับเฟส 3 - `apps/api`):**
   - **โหมดหลักที่ล็อกไว้สำหรับ MVP:** รันใน Docker ด้วย `docker compose --profile dotnet-sdk up -d api-dev` ซึ่งชี้ตรงไปที่ `apps/api/src/DocOcr.Api/DocOcr.Api.csproj` และตั้ง `LOCAL_LLM_LIFECYCLE_MODE=External` (เชื่อม host AI ผ่าน `host.docker.internal:8001` และ `host.docker.internal:8080/v1`)
   - ทางเลือกเสริมหากติดตั้งบน Windows Host (`winget install Microsoft.DotNet.SDK.10`): สามารถสลับเป็น `LOCAL_LLM_LIFECYCLE_MODE=ManagedOnDemand` เพื่อให้ `.NET` สั่งเปิด/ปิด `llama-server.exe` เองได้ตรงๆ

---

## 3. การรัน / ตรวจสอบ / หยุด SQL Server Stack

### 3.1 เตรียมไฟล์ `.env` (ครั้งเดียวต่อเครื่อง)
```powershell
Copy-Item .env.example .env
# แก้ MSSQL_SA_PASSWORD และ ConnectionStrings__DefaultConnection ใน .env ด้วยรหัสผ่านเครื่อง local ของคุณ
# ห้าม commit .env (ถูกกันไว้ใน .gitignore แล้ว)
```

### 3.2 สตาร์ต SQL Server พร้อมตั้ง `max server memory = 1536 MB` และสร้าง `DocOcrDb`
```powershell
docker compose up -d
```
- `doc-ocr-sqlserver` จะรอจน healthcheck ผ่าน (`healthy`)
- `doc-ocr-sqlserver-init` จะรัน `infra/sqlserver/init-memory.sql` แบบ idempotent เพื่อตั้ง `max server memory (MB) = 1536`, สร้างฐานข้อมูล `DocOcrDb` (โหมด `RECOVERY SIMPLE`) แล้วจบการทำงานเอง

### 3.3 ตรวจสอบสถานะ, ค่า Memory Cap และ RAM ที่ใช้จริง
```powershell
docker compose ps
docker logs doc-ocr-sqlserver-init
docker stats --no-stream doc-ocr-sqlserver
```

ตรวจสอบค่าจาก SQL Server โดยตรง:
```powershell
docker exec doc-ocr-sqlserver /bin/bash -c '/opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1,1433 -U sa -P "$MSSQL_SA_PASSWORD" -C -Q "SELECT name, value, value_in_use FROM sys.configurations WHERE name = '\''max server memory (MB)'\''; SELECT name, state_desc, recovery_model_desc FROM sys.databases WHERE name = '\''DocOcrDb'\'';"'
```

### 3.4 หยุด SQL Server เพื่อคืน RAM (ข้อมูลใน volume อยู่ครบ)
```powershell
# แนะนำ: หยุด container คืน RAM ~0.6-1.5 GB โดยเก็บ container และ volume ไว้ครบ
docker compose stop

# เปิดกลับมาใหม่ได้เร็วมาก:
docker compose start

# หากต้องการลบเฉพาะ container (volume doc_ocr_sqlserver_data ยังอยู่ครบ):
docker compose down
```
> **คำเตือน:** ห้ามใส่ `-v` (`docker compose down -v`) เว้นแต่ต้องการล้างข้อมูล SQL Server ทั้งหมดของโปรเจกต์ `doc-ocr`

---

## 4. การเชื่อมต่อ Local AI Host Workers (เฟส 3)

เนื่องจาก Local AI ใช้ CPU AVX-512 และต้องคืน RAM เร็ว จึงรันเป็น **Host Process** (ไม่เอาเข้า Docker container):

| Worker | Host Endpoint (สำหรับ `.NET` บน Host) | Docker Endpoint (สำหรับ `.NET` ใน `--profile dotnet-sdk`) |
| :--- | :--- | :--- |
| OCR Worker (`openthaiocr 2.2.1`, OpenVINO `threads=4`, `pypdfium2`) | `http://127.0.0.1:8001` (`GET /health`, `POST /ocr/page`) | `http://host.docker.internal:8001` |
| Portable `llama-server` (`qwen2.5-3b-instruct-q4_k_m.gguf`) | `http://127.0.0.1:8080/v1` (`POST /tokenize`, `POST /v1/chat/completions`) | `http://host.docker.internal:8080/v1` |

### คำสั่งรัน `llama-server` แบบ Manual (`LOCAL_LLM_LIFECYCLE_MODE=External`)
```powershell
& "$env:LOCAL_LLM_EXE_PATH" `
  -m "$env:LOCAL_LLM_MODEL_PATH" `
  --host 127.0.0.1 --port 8080 `
  -np 1 -c 4096 -t 4
```
- ห้ามเพิ่ม `-c` เป็น `8192` และห้ามเพิ่ม `-t 8` (Benchmark ยืนยันว่า SMT contention ทำให้ช้าลง)
- เมื่อใช้งานบน Windows Host กับ `.NET 10` ในเฟส 3 แนะนำตั้ง `LOCAL_LLM_LIFECYCLE_MODE=ManagedOnDemand` และ `LOCAL_LLM_IDLE_UNLOAD_SECONDS=60` เพื่อให้ `.NET` สตาร์ตเฉพาะตอนมีงานและปิดคืน RAM 3.4 GB อัตโนมัติ

---

## 5. Secret Boundary และแนวทางสลับไป Azure AI Foundry

- **MVP Default:** ตั้ง `DEFAULT_WORKSPACE_PROVIDER=LOCAL_CPU` หรือ `MOCK_FOUNDRY` (ไม่ใช้ external API key)
- **เมื่อพร้อมต่อ Azure AI Foundry (Phase 2+):**
  1. เก็บเฉพาะชื่อ reference (`secret_ref`, เช่น `FOUNDRY_API_KEY_DEFAULT`) ในตาราง `WorkspaceProviderConfigs` ห้ามเก็บ API key จริงลง SQL Server
  2. ใส่ค่าจริงเฉพาะใน `.env` (gitignored), `.NET User Secrets`, หรือ Azure Key Vault เท่านั้น:
     - `AZURE_FOUNDRY_ENDPOINT`
     - `AZURE_FOUNDRY_API_VERSION`
     - `AZURE_FOUNDRY_OCR_DEPLOYMENT`
     - `AZURE_FOUNDRY_VISION_DEPLOYMENT`
     - `FOUNDRY_API_KEY_DEFAULT`
  3. ห้ามส่งตัวแปร secret ใดๆ ให้ Next.js (`NEXT_PUBLIC_*`)

---

## 6. Phase 3 Pre-Flight Checklist

- [ ] `VirtualMachinePlatform` + WSL2 เปิดใช้งานแล้ว และ `docker info` ตอบกลับปกติ
- [ ] รัน `.\infra\scripts\preflight.ps1` แล้ว `FAIL=0`
- [ ] สร้าง `.env` จาก `.env.example` พร้อมเปลี่ยน `MSSQL_SA_PASSWORD` จากค่า placeholder
- [ ] `docker compose up -d` ผ่าน, `doc-ocr-sqlserver` เป็น `healthy`, และ `max server memory (MB)` = `1536` (`value_in_use = 1536`)
- [ ] `DocOcrDb` ถูกสร้างและพร้อมรับ migration จาก Strata (เฟส 2.2 / U2)
- [ ] เลือกแนวทาง `.NET 10` (ค่าเริ่มต้น: `--profile dotnet-sdk` + `LOCAL_LLM_LIFECYCLE_MODE=External` ชี้ไปที่ `apps/api`, หรือลง `.NET 10 SDK` บน host เพื่อใช้ `ManagedOnDemand`)
- [ ] ติดตั้ง VC++ Redistributable 2015-2022 x64 (14.40+) หากต้องใช้ไลบรารีที่พึ่งพา `vcruntime140_1.dll` / ONNX Runtime
