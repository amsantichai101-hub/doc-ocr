using DocOcr.Api.Auth;
using DocOcr.Application.Abstractions;
using DocOcr.Application.Options;
using DocOcr.Infrastructure.Lifecycle;
using DocOcr.Infrastructure.Persistence;
using DocOcr.Infrastructure.Providers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

// Enforce 20 MB upload ceiling at Kestrel boundary (BR-11)
builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.Limits.MaxRequestBodySize = 20 * 1024 * 1024;
});

builder.Services.Configure<DocOcrOptions>(options =>
{
    builder.Configuration.GetSection(DocOcrOptions.SectionName).Bind(options);

    // Align flat Docker/env variables from docker-compose.yml & .env.example
    options.StorageRoot = builder.Configuration["STORAGE_ROOT"] ?? options.StorageRoot;
    options.CorsAllowedOrigins = builder.Configuration["CORS_ALLOWED_ORIGINS"] ?? options.CorsAllowedOrigins;
    options.LocalOcrBaseUrl = builder.Configuration["LOCAL_OCR_BASE_URL"] ?? options.LocalOcrBaseUrl;
    options.LocalLlmBaseUrl = builder.Configuration["LOCAL_LLM_BASE_URL"] ?? options.LocalLlmBaseUrl;
    options.LocalLlmModel = builder.Configuration["LOCAL_LLM_MODEL"] ?? options.LocalLlmModel;

    if (Enum.TryParse<LocalLlmLifecycleMode>(
        builder.Configuration["LOCAL_LLM_LIFECYCLE_MODE"],
        ignoreCase: true,
        out var lifecycleMode))
    {
        options.LocalLlmLifecycleMode = lifecycleMode;
    }
});

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? string.Empty;

builder.Services.AddDbContext<DocOcrDbContext>(db =>
{
    db.UseSqlServer(connectionString, sql =>
    {
        sql.EnableRetryOnFailure(maxRetryCount: 3);
    });
});

builder.Services.AddHttpContextAccessor();
builder.Services.AddProblemDetails();
builder.Services.AddScoped<IMvpActorContextResolver, HeaderMvpActorContextResolver>();
builder.Services.AddSingleton<ILocalLlmLifecycleManager, LocalLlmLifecycleManager>();
builder.Services.AddSingleton<IDocumentExtractionProvider, LocalCpuExtractionProvider>();
builder.Services.AddSingleton<IDocumentExtractionProvider, MockFoundryExtractionProvider>();

var allowedOrigins = (builder.Configuration["CORS_ALLOWED_ORIGINS"]
    ?? "http://127.0.0.1:3000,http://localhost:3000")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

builder.Services.AddCors(cors =>
{
    cors.AddPolicy("DocOcrWeb", policy =>
    {
        policy
            .WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .WithExposedHeaders("Content-Disposition", "X-Correlation-Id");
    });
});

var app = builder.Build();

app.UseExceptionHandler();
app.UseCors("DocOcrWeb");

var apiV1 = app.MapGroup("/api/v1");

// Skeleton health route (Phase 3.2 Anvil wires full SQL/OCR/LLM probes and U3-U6 endpoints)
apiV1.MapGet("/health", (IOptions<DocOcrOptions> opts, ILocalLlmLifecycleManager llm) =>
{
    return Results.Ok(new
    {
        status = "ok",
        scaffold = true,
        db = new { ok = false },
        localOcr = new { ok = false, version = (string?)null, baseUrl = opts.Value.LocalOcrBaseUrl },
        localLlm = new
        {
            state = llm.GetCurrentState(),
            lifecycleMode = llm.Mode.ToString(),
            model = opts.Value.LocalLlmModel
        }
    });
});

app.Run();
