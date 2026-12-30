using DocOcr.Domain.Entities;
using DocOcr.Domain.Enums;

namespace DocOcr.Application.Abstractions;

public sealed record ProviderCapabilities(
    ProviderType ProviderType,
    QueueLane QueueLane,
    bool SupportsOcrMode,
    bool SupportsVisionMode,
    int? MaxPagesPerDocument,
    bool RequiresLocalLlmLifecycle);

public sealed record ProviderDiagnostic(
    string Code,
    string Severity,
    string Message);

public sealed record ProviderHealthResult(
    ProviderType ProviderType,
    bool Reachable,
    int LatencyMs,
    ProviderCapabilities Capabilities,
    IReadOnlyList<ProviderDiagnostic> Diagnostics);

public sealed record ExtractionExecutionRequest(
    Guid WorkspaceId,
    Guid DocumentId,
    Guid JobId,
    int RunNumber,
    string StoragePath,
    string ContentType,
    int PageCount,
    string SchemaJson,
    ProcessingMode ProcessingMode,
    WorkspaceProviderConfig ProviderConfig,
    MockScenario? MockScenarioOverride = null,
    int? MockLatencyMsOverride = null);

public sealed record ExtractionProgressEvent(
    JobProgressStage Stage,
    int CurrentPage,
    int TotalPages);

public sealed record ExtractionExecutionResult(
    RunStatus RunStatus,
    string? RawOcrText,
    string? RawModelOutput,
    string? ExtractedDataJson,
    string? ParseErrorMessage,
    int? OcrDurationMs,
    int? LlmDurationMs,
    int TotalDurationMs,
    int? PromptTokens,
    int? CompletionTokens);

/// <summary>
/// Core extraction provider abstraction (Blueprint Section 4.1).
/// LocalCpu, MockFoundry, and future AzureAiFoundry implement this interface.
/// </summary>
public interface IDocumentExtractionProvider
{
    ProviderCapabilities Capabilities { get; }

    Task<ProviderHealthResult> CheckHealthAsync(
        WorkspaceProviderConfig config,
        CancellationToken ct);

    Task<ExtractionExecutionResult> ExecuteAsync(
        ExtractionExecutionRequest request,
        IProgress<ExtractionProgressEvent> progress,
        CancellationToken ct);
}
