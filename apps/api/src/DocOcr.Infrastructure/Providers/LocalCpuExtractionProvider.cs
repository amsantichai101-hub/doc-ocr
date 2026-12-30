using DocOcr.Application.Abstractions;
using DocOcr.Domain.Entities;
using DocOcr.Domain.Enums;

namespace DocOcr.Infrastructure.Providers;

/// <summary>
/// Phase 3.1 scaffold stub for Local CPU 2-stage pipeline (openthaiocr :8001 -> llama-server :8080/v1).
/// Anvil (3.2) fills in Stage 1 OCR per-page, /tokenize budget check, and Stage 2 JSON extraction (U4).
/// </summary>
public sealed class LocalCpuExtractionProvider : IDocumentExtractionProvider
{
    public ProviderCapabilities Capabilities { get; } = new(
        ProviderType.LOCAL_CPU,
        QueueLane.LOCAL_CPU,
        SupportsOcrMode: true,
        SupportsVisionMode: false,
        MaxPagesPerDocument: 5,
        RequiresLocalLlmLifecycle: true);

    public Task<ProviderHealthResult> CheckHealthAsync(
        WorkspaceProviderConfig config,
        CancellationToken ct)
    {
        throw new NotImplementedException("LocalCpuExtractionProvider health check is implemented in Phase 3.2 (U4).");
    }

    public Task<ExtractionExecutionResult> ExecuteAsync(
        ExtractionExecutionRequest request,
        IProgress<ExtractionProgressEvent> progress,
        CancellationToken ct)
    {
        throw new NotImplementedException("LocalCpuExtractionProvider execution pipeline is implemented in Phase 3.2 (U4).");
    }
}
