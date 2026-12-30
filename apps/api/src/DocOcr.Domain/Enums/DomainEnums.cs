namespace DocOcr.Domain.Enums;

public enum ActorRole
{
    WORKSPACE_ADMIN,
    OPERATOR,
    VIEWER
}

public enum ProviderType
{
    LOCAL_CPU,
    MOCK_FOUNDRY,
    AZURE_AI_FOUNDRY
}

public enum ProcessingMode
{
    OCR,
    VISION
}

public enum QueueLane
{
    LOCAL_CPU,
    FOUNDRY
}

public enum DocumentTypeStatus
{
    ACTIVE,
    ARCHIVED
}

public enum DocumentReviewStatus
{
    PENDING_EXTRACTION,
    NEEDS_REVIEW,
    APPROVED
}

public enum JobStatus
{
    QUEUED,
    PROCESSING,
    COMPLETED,
    FAILED,
    CANCELLED
}

public enum JobProgressStage
{
    QUEUED,
    OCR_RUNNING,
    LLM_BOOTING,
    LLM_RUNNING,
    PARSING,
    VALIDATING,
    COMPLETED,
    FAILED,
    CANCELLED
}

public enum RunStatus
{
    EXTRACTED,
    PARSE_ERROR
}

public enum RevisionKind
{
    DRAFT,
    COMPARE_RESOLVED,
    APPROVED
}

public enum MockScenario
{
    SUCCESS,
    MISSING_REQUIRED,
    PARSE_ERROR,
    TIMEOUT,
    PROVIDER_UNAVAILABLE
}
