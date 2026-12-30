namespace DocOcr.Domain.Entities;

/// <summary>
/// Core domain entity mappings aligned 1:1 with db/migrations/001_initial_schema.sql.
/// SQL migration scripts remain the single source of truth for DDL, CHECK constraints,
/// filtered unique indexes, and TR_AuditEvents_AppendOnly.
/// </summary>
public sealed class Workspace
{
    public Guid WorkspaceId { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class WorkspaceProviderConfig
{
    public Guid WorkspaceId { get; set; }
    public string ActiveProvider { get; set; } = "LOCAL_CPU";
    public string? OcrModel { get; set; }
    public string? LlmModel { get; set; }
    public string? VisionModel { get; set; }
    public string? ProviderSettingsJson { get; set; }
    public string? SecretRef { get; set; }
    public string UpdatedByActor { get; set; } = "system";
    public DateTime UpdatedAt { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

public sealed class DocumentType
{
    public Guid DocumentTypeId { get; set; }
    public Guid WorkspaceId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string DefaultProcessingMode { get; set; } = "OCR";
    public string Status { get; set; } = "ACTIVE";
    public Guid? CurrentVersionId { get; set; }
    public string CreatedByActor { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

public sealed class DocumentTypeVersion
{
    public Guid DocumentTypeVersionId { get; set; }
    public Guid DocumentTypeId { get; set; }
    public int VersionNumber { get; set; }
    public string SchemaJson { get; set; } = string.Empty;
    public string SchemaHash { get; set; } = string.Empty;
    public string CreatedByActor { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
}

public sealed class ExcelTemplate
{
    public Guid ExcelTemplateId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid DocumentTypeId { get; set; }
    public int VersionNumber { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string StoragePath { get; set; } = string.Empty;
    public long FileSizeBytes { get; set; }
    public string Sha256 { get; set; } = string.Empty;
    public string SheetsMetadataJson { get; set; } = "[]";
    public string UploadedByActor { get; set; } = string.Empty;
    public DateTime UploadedAt { get; set; }
}

public sealed class OutputDestinationConfig
{
    public Guid DestinationConfigId { get; set; }
    public Guid DocumentTypeId { get; set; }
    public Guid DocumentTypeVersionId { get; set; }
    public bool EnableDynamicJsonDb { get; set; } = true;
    public bool EnableExcelExport { get; set; }
    public Guid? ExcelTemplateId { get; set; }
    public string? ExcelMappingJson { get; set; }
    public string UpdatedByActor { get; set; } = string.Empty;
    public DateTime UpdatedAt { get; set; }
}

public sealed class Document
{
    public long RowSeq { get; set; }
    public Guid DocumentId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid DocumentTypeId { get; set; }
    public Guid DocumentTypeVersionId { get; set; }
    public string OriginalFileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = string.Empty;
    public long FileSizeBytes { get; set; }
    public string Sha256 { get; set; } = string.Empty;
    public int PageCount { get; set; }
    public string StoragePath { get; set; } = string.Empty;
    public string ReviewStatus { get; set; } = "PENDING_EXTRACTION";
    public Guid? CurrentRevisionId { get; set; }
    public Guid? LatestApprovedRevisionId { get; set; }
    public byte[] RowVersion { get; set; } = [];
    public string CreatedByActor { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class ProcessingQueueItem
{
    public long QueueSeq { get; set; }
    public Guid JobId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid DocumentId { get; set; }
    public string QueueLane { get; set; } = "LOCAL_CPU";
    public string ProviderType { get; set; } = "LOCAL_CPU";
    public string ProcessingMode { get; set; } = "OCR";
    public string ModelSnapshotJson { get; set; } = "{}";
    public string Status { get; set; } = "QUEUED";
    public bool CancelRequested { get; set; }
    public string? ProgressStage { get; set; }
    public int CurrentPage { get; set; }
    public int TotalPages { get; set; } = 1;
    public string? LeaseOwner { get; set; }
    public DateTime? LeaseExpiresAt { get; set; }
    public string? ErrorCode { get; set; }
    public string? ErrorMessage { get; set; }
    public int AttemptNumber { get; set; } = 1;
    public Guid? ParentJobId { get; set; }
    public string? IdempotencyKey { get; set; }
    public string RequestedByActor { get; set; } = string.Empty;
    public string RequestedByRole { get; set; } = string.Empty;
    public DateTime EnqueuedAt { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
}

public sealed class ExtractionRun
{
    public long RowSeq { get; set; }
    public Guid RunId { get; set; }
    public Guid JobId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid DocumentTypeVersionId { get; set; }
    public int RunNumber { get; set; }
    public string ProviderType { get; set; } = string.Empty;
    public string ProcessingMode { get; set; } = string.Empty;
    public string? OcrModel { get; set; }
    public string? LlmOrVisionModel { get; set; }
    public string RunStatus { get; set; } = "EXTRACTED";
    public string? RawOcrText { get; set; }
    public string? RawModelOutput { get; set; }
    public string? ExtractedDataJson { get; set; }
    public string? ParseErrorMessage { get; set; }
    public string? ValidationIssuesJson { get; set; }
    public int? OcrDurationMs { get; set; }
    public int? LlmDurationMs { get; set; }
    public int TotalDurationMs { get; set; }
    public int? PromptTokens { get; set; }
    public int? CompletionTokens { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class DocumentRevision
{
    public long RowSeq { get; set; }
    public Guid RevisionId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid DocumentTypeVersionId { get; set; }
    public int RevisionNumber { get; set; }
    public string RevisionKind { get; set; } = "DRAFT";
    public Guid? SourceRunId { get; set; }
    public Guid? CompareLeftRunId { get; set; }
    public Guid? CompareRightRunId { get; set; }
    public string? FieldProvenanceJson { get; set; }
    public string DataJson { get; set; } = "{}";
    public bool IsValid { get; set; }
    public string? ValidationErrorsJson { get; set; }
    public string CreatedByActor { get; set; } = string.Empty;
    public string CreatedByRole { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
}

public sealed class DynamicJsonRecord
{
    public long RowSeq { get; set; }
    public Guid RecordId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid DocumentTypeId { get; set; }
    public Guid DocumentTypeVersionId { get; set; }
    public Guid ApprovedRevisionId { get; set; }
    public Guid? SourceRunId { get; set; }
    public int CommitVersion { get; set; } = 1;
    public string? LastIdempotencyKey { get; set; }
    public string PayloadJson { get; set; } = "{}";
    public string CommittedByActor { get; set; } = string.Empty;
    public DateTime CommittedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class ExcelExportArtifact
{
    public long RowSeq { get; set; }
    public Guid ExportId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid DocumentTypeVersionId { get; set; }
    public Guid ExcelTemplateId { get; set; }
    public Guid ApprovedRevisionId { get; set; }
    public int RevisionNumber { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string StoragePath { get; set; } = string.Empty;
    public long FileSizeBytes { get; set; }
    public string Sha256 { get; set; } = string.Empty;
    public string CreatedByActor { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
}

public sealed class AuditEvent
{
    public long AuditEventId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid? DocumentId { get; set; }
    public string EntityType { get; set; } = string.Empty;
    public string EntityId { get; set; } = string.Empty;
    public string EventType { get; set; } = string.Empty;
    public string ActorId { get; set; } = string.Empty;
    public string ActorRole { get; set; } = string.Empty;
    public Guid? CorrelationId { get; set; }
    public string? PayloadJson { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class IdempotencyRecord
{
    public Guid WorkspaceId { get; set; }
    public string Scope { get; set; } = string.Empty;
    public string IdempotencyKey { get; set; } = string.Empty;
    public string RequestHash { get; set; } = string.Empty;
    public short ResponseStatusCode { get; set; }
    public string ResponseBodyJson { get; set; } = "{}";
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
}
