using DocOcr.Application.Abstractions;
using DocOcr.Application.Options;
using Microsoft.Extensions.Options;

namespace DocOcr.Infrastructure.Lifecycle;

/// <summary>
/// Manages llama-server lifecycle.
/// In locked MVP Docker mode (`--profile dotnet-sdk`), Mode defaults to `External`
/// and checks host llama-server over `http://host.docker.internal:8080/v1` without
/// attempting to spawn Windows host binaries from inside the Linux container.
/// </summary>
public sealed class LocalLlmLifecycleManager(IOptions<DocOcrOptions> options)
    : ILocalLlmLifecycleManager
{
    private readonly DocOcrOptions _options = options.Value;

    public LocalLlmLifecycleMode Mode => _options.LocalLlmLifecycleMode;

    public string GetCurrentState()
    {
        return Mode == LocalLlmLifecycleMode.External ? "EXTERNAL" : "STOPPED";
    }

    public Task EnsureRunningAsync(CancellationToken ct)
    {
        if (Mode == LocalLlmLifecycleMode.External)
        {
            // External lifecycle: Anvil (3.2) verifies GET /health against LocalLlmBaseUrl.
            return Task.CompletedTask;
        }

        // ManagedOnDemand implementation scheduled for host-mode support (U4).
        throw new NotImplementedException(
            "ManagedOnDemand llama-server supervisor is implemented in Phase 3.2 (Anvil).");
    }

    public void ReleaseLease()
    {
        // No-op in External mode; triggers 60s idle-unload timer in ManagedOnDemand mode.
    }
}
