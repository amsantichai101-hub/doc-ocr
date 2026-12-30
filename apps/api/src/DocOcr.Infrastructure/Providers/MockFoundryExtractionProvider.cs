using DocOcr.Application.Abstractions;
using DocOcr.Domain.Entities;
using DocOcr.Domain.Enums;

namespace DocOcr.Infrastructure.Providers;

/// <summary>
/// Phase 3.1 scaffold stub for deterministic Mock Foundry provider (OCR + Vision + chaos knobs).
/// Anvil (3.2) fills in schema-driven deterministic JSON synthesis and scenario simulation (U4).
/// </summary>
public sealed class MockFoundryExtractionProvider : IDocumentExtractionProvider
{
    public ProviderCapabilities Capabilities { get; } = new(
        ProviderType.MOCK_FOUNDRY,
        QueueLane.FOUNDRY,
        SupportsOcrMode: true,
        SupportsVisionMode: true,
        MaxPagesPerDocument: 50,
        RequiresLocalLlmLifecycle: false);

    public Task<ProviderHealthResult> CheckHealthAsync(
        WorkspaceProviderConfig config,
        CancellationToken ct)
    {
        var result = new ProviderHealthResult(
            ProviderType.MOCK_FOUNDRY,
            Reachable: true,
            LatencyMs: 5,
            Capabilities,
            [new ProviderDiagnostic("MOCK_READY", "INFO", "In-process MockFoundryExtractionProvider ready.")]);

        return Task.FromResult(result);
    }

    public Task<ExtractionExecutionResult> ExecuteAsync(
        ExtractionExecutionRequest request,
        IProgress<ExtractionProgressEvent> progress,
        CancellationToken ct)
    {
        throw new NotImplementedException("MockFoundryExtractionProvider execution is implemented in Phase 3.2 (U4).");
    }
}
