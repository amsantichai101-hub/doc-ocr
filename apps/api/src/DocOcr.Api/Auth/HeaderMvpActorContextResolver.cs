using DocOcr.Application.Abstractions;
using DocOcr.Domain.Enums;

namespace DocOcr.Api.Auth;

/// <summary>
/// MVP Header-based actor resolver (X-Workspace-Id, X-Actor-Role, X-Actor-Id, X-Correlation-Id).
/// Single swap point when moving to JWT/OIDC in Phase 2+.
/// </summary>
public sealed class HeaderMvpActorContextResolver(IHttpContextAccessor httpContextAccessor)
    : IMvpActorContextResolver
{
    public const string WorkspaceHeader = "X-Workspace-Id";
    public const string ActorRoleHeader = "X-Actor-Role";
    public const string ActorIdHeader = "X-Actor-Id";
    public const string CorrelationHeader = "X-Correlation-Id";

    public MvpActorContext ResolveRequired()
    {
        return ResolveOptional()
            ?? throw new InvalidOperationException(
                $"Missing or invalid required headers: {WorkspaceHeader}, {ActorRoleHeader}, {ActorIdHeader}.");
    }

    public MvpActorContext? ResolveOptional()
    {
        var headers = httpContextAccessor.HttpContext?.Request.Headers;
        if (headers is null)
        {
            return null;
        }

        if (!Guid.TryParse(headers[WorkspaceHeader].FirstOrDefault(), out var workspaceId))
        {
            return null;
        }

        if (!Enum.TryParse<ActorRole>(headers[ActorRoleHeader].FirstOrDefault(), ignoreCase: true, out var actorRole))
        {
            return null;
        }

        var actorId = headers[ActorIdHeader].FirstOrDefault()?.Trim();
        if (string.IsNullOrWhiteSpace(actorId))
        {
            return null;
        }

        var correlationId = Guid.TryParse(headers[CorrelationHeader].FirstOrDefault(), out var parsedCorr)
            ? parsedCorr
            : Guid.NewGuid();

        return new MvpActorContext(workspaceId, actorId, actorRole, correlationId);
    }
}
