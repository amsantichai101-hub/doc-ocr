using DocOcr.Application.Abstractions;

namespace DocOcr.Application.Options;

public sealed class DocOcrOptions
{
    public const string SectionName = "DocOcr";

    public string StorageRoot { get; set; } = "/data/runtime-storage";
    public string CorsAllowedOrigins { get; set; } = "http://127.0.0.1:3060,http://localhost:3060";

    // Local AI endpoints (Docker default targets host AI workers via host.docker.internal)
    public string LocalOcrBaseUrl { get; set; } = "http://host.docker.internal:8001";
    public string LocalLlmBaseUrl { get; set; } = "http://host.docker.internal:8080/v1";
    public string LocalLlmModel { get; set; } = "qwen2.5-3b-instruct-q4_k_m.gguf";

    // Locked MVP Docker default: External
    public LocalLlmLifecycleMode LocalLlmLifecycleMode { get; set; } = LocalLlmLifecycleMode.External;
    public int LocalLlmIdleUnloadSeconds { get; set; } = 60;
    public int LocalLlmBootTimeoutSeconds { get; set; } = 20;
    public int LocalOcrTimeoutSecondsPerPage { get; set; } = 30;
    public int LocalLlmTimeoutSecondsPerPage { get; set; } = 180;
    public int LocalCpuMaxPagesPerDocument { get; set; } = 5;

    // Mock Foundry defaults
    public int MockFoundryDefaultLatencyMs { get; set; } = 1500;
    public string MockFoundryDefaultScenario { get; set; } = "SUCCESS";
}
