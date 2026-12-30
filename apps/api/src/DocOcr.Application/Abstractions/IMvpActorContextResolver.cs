using DocOcr.Domain.Enums;

namespace DocOcr.Application.Abstractions;

public sealed record MvpActorContext(
    Guid WorkspaceId,
    string ActorId,
    ActorRole ActorRole,
    Guid CorrelationId);

/// <summary>
/// Single Auth Swap Boundary (Blueprint Section 6.1).
/// Reads X-Workspace-Id, X-Actor-Role, X-Actor-Id in MVP; swap only this
/// implementation when migrating to JWT/OIDC.
/// </summary>
public interface IMvpActorContextResolver
{
    MvpActorContext ResolveRequired();
    MvpActorContext? ResolveOptional();
}
