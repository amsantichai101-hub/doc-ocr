# Doc-OCR `.NET 10` Modular Monolith (`apps/api`)

> **Verification Status:** Static Scaffold (Phase 3.1 by Forge). **ยังไม่ได้รัน `dotnet restore` / `dotnet build`** เนื่องจาก Host ยังไม่มี `.NET 10 SDK` และ Docker Desktop engine ปิดอยู่ (รอผู้ใช้เปิด WSL2/รีบูตก่อนส่งต่อให้ Anvil เฟส 3.2)

## Locked Runtime Decisions
- **Container Profile:** `docker compose --profile dotnet-sdk up -d api-dev` (ชี้ตรงมาที่ `apps/api/src/DocOcr.Api/DocOcr.Api.csproj`)
- **LLM Lifecycle Mode:** `LOCAL_LLM_LIFECYCLE_MODE=External` (เชื่อม host OCR `http://host.docker.internal:8001` และ host `llama-server` `http://host.docker.internal:8080/v1`)
- **Strata EF Core Rule (Already Wired):** `DocOcrDbContext` ตั้ง `.ToTable("AuditEvents", "dbo", tb => tb.HasTrigger("TR_AuditEvents_AppendOnly"))` ไว้เรียบร้อยแล้ว ห้ามใช้ `dotnet ef database update` แทน `db/migrations/*.sql`

## First Verification Commands for Anvil (3.2) Once WSL2/Docker Is Ready
```powershell
docker compose --profile dotnet-sdk run --rm api-dev dotnet build apps/api/DocOcr.slnx
docker compose --profile dotnet-sdk run --rm api-dev dotnet test apps/api/DocOcr.slnx
```
