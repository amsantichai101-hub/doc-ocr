# Local AI Hardware Audit & CPU Benchmark Report

> Source: Quant (Phase 1.2) + User Confirmed Runtime Choices for Phase 2
> Target Stack: `llama-server` (portable) + `openthaiocr 2.2.1` (OpenVINO) + Docker SQL Server (`<= 1.5-2 GB`)

## 1. Real Machine & Installed Stack `[measured]`
- **Machine / OS:** HP EliteBook 840 G8, Windows 11 Pro 64-bit `10.0.26200`
- **CPU:** Intel Core i7-1185G7 @ 3.00GHz (4C/8T, AVX-512 supported via `ggml-cpu-icelake.dll`)
- **GPU / iGPU:** Intel Iris Xe Graphics (`32.0.101.7088`, Vulkan 1.4.323), no NVIDIA/CUDA, Dedicated VRAM 0 GB
- **RAM:** 16 GB (15.73 GB usable) DDR4-3200 **Single-Channel 1 DIMM (Slot 2)**; free RAM before/after tests: `4.51 - 5.90 GB`
- **Disk `C:`:** NVMe SSD (SK hynix BC711, 474.2 GB), free `~376.8 GB`
- **Installed on host:** Docker Desktop `4.102.0`, Node.js `24.15.0`, Git `2.54.0`, winget, VS Code
- **Not installed globally on host:** Ollama, llama.cpp, LM Studio, Python/uv/Conda, `.NET 10 SDK`, SQL Server service; ports `11434, 1234, 8188, 8080, 8000, 7860, 5000, 5001, 3000, 1433` are all free
- **Portable assets downloaded by Quant (in Quant workspace `bench/`, ~2.2 GB):** `uv 0.14.0`, Python `3.12.16` + `openvino 2026.5.1`, `openthaiocr 2.1.4` (6.3 MB), `llama.cpp b13805` win-cpu-x64, `qwen2.5-3b-instruct-q4_k_m.gguf` (2,007.4 MB)

## 2. Measured CPU Benchmarks

### OCR: `openthaiocr 2.1.4` (User approved upgrade to `v2.2.1` +1.6 MB for Thai numeral fix)
- Test document: Thai-English tax invoice A4 200 DPI (`1654x2339`, 42 lines, 1,105 chars)
- OpenVINO `2026.5.1` `threads=1`: cold `1.74 s`, first page `8.62 s`, warm avg `7.59 s/page`, Peak RAM `429.4 MB` `[measured]`
- OpenVINO `2026.5.1` `threads=2`: cold `0.89 s`, first page `3.45 s`, warm avg `5.10 s/page`, Peak RAM `431.9 MB` `[measured]`
- OpenVINO `2026.5.1` `threads=4` **(recommended)**: cold `0.92 s`, first page `2.01 s`, warm avg **`2.06 s/page`** (`1.91-2.28 s`), Idle RAM `114.7 MB`, Peak RAM **`431.4 MB`** `[measured]`
- ONNX Runtime `1.32.0`: crashes (`0xC0000005`) due to old `System32\msvcp140.dll` (`14.13.26118.0`, 2018) `[measured]`
- Note: `openthaiocr` (`OCR-Text`) extracts printed text only (no Markdown/table layout); local Markdown GGUF (`0.63B`) is ~146 s/page on 4T CPU `[inferred]` and unsuitable here.

### LLM JSON Structuring: `qwen2.5-3b-instruct-q4_k_m.gguf` (CPU AVX-512 via `llama.cpp b13805`)
- `llama-bench` (`pp512` / `tg128`):
  - `t=2`: pp `47.19 tok/s` | tg `6.76 tok/s` `[measured]`
  - `t=4` **(dev balanced)**: pp **`58.22 tok/s`** | tg **`7.80 tok/s`** `[measured]`
  - `t=6` **(max speed)**: pp **`66.59 tok/s`** | tg **`8.23 tok/s`** `[measured]`
  - `t=8`: pp `68.41 tok/s` | tg `7.69 tok/s` `[measured]` (SMT contention: DO NOT use 8)
- E2E `llama-server` OCR text -> JSON (803 prompt tok -> 483 JSON tok, `valid_json=true`):
  - `ctx=2048, t=4`: cold `3.12 s`, Idle RSS `3,258.5 MB`, Peak RSS **`3,323.9 MB`**, pp `57.61 tok/s`, tg `7.19 tok/s`, total **`80.95 s`** `[measured]`
  - `ctx=4096, t=4`: cold `2.66 s`, Idle RSS `3,329.9 MB`, Peak RSS **`3,395.6 MB`**, pp `57.22 tok/s`, tg `6.99 tok/s`, total **`82.95 s`** `[measured]`
  - `ctx=4096, t=6`: cold `2.66 s`, Idle RSS `3,330.1 MB`, Peak RSS **`3,396.5 MB`**, pp `63.23 tok/s`, tg `7.42 tok/s`, total **`77.63 s`** `[measured]`
- **E2E Time per Document (Single-Queue CPU):**
  - 1 A4 page: **`~80-86 s`** `[measured]` (+`~3.5 s` cold load on first job); compact JSON (`~250-300 tok`) estimated **`~50-60 s`** `[estimated]`
  - 3-5 pages: estimated **`~2.3-3.2 min`** `[estimated]`

## 3. Recommended Single-Queue CPU Config (16 GB RAM Budget)
- **SQL Server Memory Cap:** `max server memory <= 1,536-2,048 MB` `[estimated]` so >= 4.0 GB headroom remains for AI stack (`OCR 0.43 GB + Qwen 3.4 GB`)
- **LLM (`llama-server` portable):**
  - `Q4_K_M`, `-np 1` (single parallel slot), `-c 4096` (`num_ctx=4096`; never >= 8192), `-t 4` (dev with stack) or `-t 6` (dedicated), `temperature=0`, `max_tokens=512..768`, compact JSON prompt
  - Short idle lifecycle / unload between bursts (`keep_alive` short or on-demand start/stop) because cold load from NVMe is only `2.7-3.1 s` `[measured]` and frees `~3.4 GB` RAM
  - API Protocol: **OpenAI-compatible `POST /v1/chat/completions`** (`response_format: {"type": "json_object"}`) on `http://127.0.0.1:8080/v1` (or `host.docker.internal:8080/v1` from containers) so switching to Azure AI Foundry only swaps `BaseUrl / ApiKey / Model`
- **OCR Worker (`openthaiocr 2.2.1`):**
  - Local Python FastAPI/HTTP worker (`backend="openvino"`, `threads=4`, single worker) on `http://127.0.0.1:8001/ocr` (Idle RAM `~115 MB`, Peak `431 MB`)
- **Backend Timeouts (.NET 10):**
  - OCR call: `30 s/page`
  - LLM JSON call: `180 s/page`
  - Multi-page job: `300-600 s`
  - Must be **Async Queue + Polling/SSE** (never block Next.js HTTP requests)

## 4. OS Prerequisite Note (User-Handled)
- `C:\Windows\System32\msvcp140.dll` is `14.13.26118.0` (2018) and `vcruntime140_1.dll` is missing `[measured]`.
- User will install **Microsoft Visual C++ Redistributable 2015-2022 x64 (14.40+)** manually as needed. Bastion must NOT attempt OS Admin installation; document a clear preflight check & warning in README/scripts instead.
