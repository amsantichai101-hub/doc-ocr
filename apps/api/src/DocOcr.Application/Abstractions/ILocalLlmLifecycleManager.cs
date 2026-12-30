namespace DocOcr.Application.Abstractions;

public enum LocalLlmLifecycleMode
{
    /// <summary>
    /// Default for Docker `--profile dotnet-sdk`: API connects to host llama-server
    /// via http://host.docker.internal:8080/v1 without attempting to spawn host executables.
    /// </summary>
    External,

    /// <summary>
    /// Windows host runtime mode: .NET 10 spawns llama-server.exe on demand and
    /// stops it after IdleUnloadSeconds (default 60s) to free ~3.4 GB RAM.
    /// </summary>
    ManagedOnDemand
}

public interface ILocalLlmLifecycleManager
{
    LocalLlmLifecycleMode Mode { get; }
    string GetCurrentState();
    Task EnsureRunningAsync(CancellationToken ct);
    void ReleaseLease();
}
