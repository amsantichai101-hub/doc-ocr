using DocOcr.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DocOcr.Infrastructure.Persistence;

/// <summary>
/// EF Core DbContext mapped to Strata's raw SQL schema (db/migrations/001_initial_schema.sql).
/// Schema ownership policy: NEVER run `dotnet ef database update` against these tables;
/// db/migrations/*.sql is the single source of truth.
/// </summary>
public sealed class DocOcrDbContext(DbContextOptions<DocOcrDbContext> options) : DbContext(options)
{
    public DbSet<Workspace> Workspaces => Set<Workspace>();
    public DbSet<WorkspaceProviderConfig> WorkspaceProviderConfigs => Set<WorkspaceProviderConfig>();
    public DbSet<DocumentType> DocumentTypes => Set<DocumentType>();
    public DbSet<DocumentTypeVersion> DocumentTypeVersions => Set<DocumentTypeVersion>();
    public DbSet<ExcelTemplate> ExcelTemplates => Set<ExcelTemplate>();
    public DbSet<OutputDestinationConfig> OutputDestinationConfigs => Set<OutputDestinationConfig>();
    public DbSet<Document> Documents => Set<Document>();
    public DbSet<ProcessingQueueItem> ProcessingQueueItems => Set<ProcessingQueueItem>();
    public DbSet<ExtractionRun> ExtractionRuns => Set<ExtractionRun>();
    public DbSet<DocumentRevision> DocumentRevisions => Set<DocumentRevision>();
    public DbSet<DynamicJsonRecord> DynamicJsonRecords => Set<DynamicJsonRecord>();
    public DbSet<ExcelExportArtifact> ExcelExportArtifacts => Set<ExcelExportArtifact>();
    public DbSet<AuditEvent> AuditEvents => Set<AuditEvent>();
    public DbSet<IdempotencyRecord> IdempotencyRecords => Set<IdempotencyRecord>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Workspace>(e =>
        {
            e.ToTable("Workspaces", "dbo");
            e.HasKey(x => x.WorkspaceId);
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.Slug).HasColumnName("slug").HasMaxLength(100);
            e.Property(x => x.Name).HasColumnName("name").HasMaxLength(200);
            e.Property(x => x.IsActive).HasColumnName("is_active");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
        });

        modelBuilder.Entity<WorkspaceProviderConfig>(e =>
        {
            e.ToTable("WorkspaceProviderConfigs", "dbo");
            e.HasKey(x => x.WorkspaceId);
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.ActiveProvider).HasColumnName("active_provider").HasMaxLength(32);
            e.Property(x => x.OcrModel).HasColumnName("ocr_model").HasMaxLength(128);
            e.Property(x => x.LlmModel).HasColumnName("llm_model").HasMaxLength(128);
            e.Property(x => x.VisionModel).HasColumnName("vision_model").HasMaxLength(128);
            e.Property(x => x.ProviderSettingsJson).HasColumnName("provider_settings_json");
            e.Property(x => x.SecretRef).HasColumnName("secret_ref").HasMaxLength(256);
            e.Property(x => x.UpdatedByActor).HasColumnName("updated_by_actor").HasMaxLength(128);
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
            e.Property(x => x.RowVersion).HasColumnName("row_version").IsRowVersion();
        });

        modelBuilder.Entity<DocumentType>(e =>
        {
            e.ToTable("DocumentTypes", "dbo");
            e.HasKey(x => x.DocumentTypeId);
            e.Property(x => x.DocumentTypeId).HasColumnName("document_type_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.Name).HasColumnName("name").HasMaxLength(200);
            e.Property(x => x.Description).HasColumnName("description").HasMaxLength(1000);
            e.Property(x => x.DefaultProcessingMode).HasColumnName("default_processing_mode").HasMaxLength(16);
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16);
            e.Property(x => x.CurrentVersionId).HasColumnName("current_version_id");
            e.Property(x => x.CreatedByActor).HasColumnName("created_by_actor").HasMaxLength(128);
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
            e.Property(x => x.RowVersion).HasColumnName("row_version").IsRowVersion();
        });

        modelBuilder.Entity<DocumentTypeVersion>(e =>
        {
            e.ToTable("DocumentTypeVersions", "dbo");
            e.HasKey(x => x.DocumentTypeVersionId);
            e.Property(x => x.DocumentTypeVersionId).HasColumnName("document_type_version_id");
            e.Property(x => x.DocumentTypeId).HasColumnName("document_type_id");
            e.Property(x => x.VersionNumber).HasColumnName("version_number");
            e.Property(x => x.SchemaJson).HasColumnName("schema_json");
            e.Property(x => x.SchemaHash).HasColumnName("schema_hash").HasMaxLength(64);
            e.Property(x => x.CreatedByActor).HasColumnName("created_by_actor").HasMaxLength(128);
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
        });

        modelBuilder.Entity<ExcelTemplate>(e =>
        {
            e.ToTable("ExcelTemplates", "dbo");
            e.HasKey(x => x.ExcelTemplateId);
            e.Property(x => x.ExcelTemplateId).HasColumnName("excel_template_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentTypeId).HasColumnName("document_type_id");
            e.Property(x => x.VersionNumber).HasColumnName("version_number");
            e.Property(x => x.FileName).HasColumnName("file_name").HasMaxLength(260);
            e.Property(x => x.StoragePath).HasColumnName("storage_path").HasMaxLength(512);
            e.Property(x => x.FileSizeBytes).HasColumnName("file_size_bytes");
            e.Property(x => x.Sha256).HasColumnName("sha256").HasMaxLength(64);
            e.Property(x => x.SheetsMetadataJson).HasColumnName("sheets_metadata_json");
            e.Property(x => x.UploadedByActor).HasColumnName("uploaded_by_actor").HasMaxLength(128);
            e.Property(x => x.UploadedAt).HasColumnName("uploaded_at");
        });

        modelBuilder.Entity<OutputDestinationConfig>(e =>
        {
            e.ToTable("OutputDestinationConfigs", "dbo");
            e.HasKey(x => x.DestinationConfigId);
            e.Property(x => x.DestinationConfigId).HasColumnName("destination_config_id");
            e.Property(x => x.DocumentTypeId).HasColumnName("document_type_id");
            e.Property(x => x.DocumentTypeVersionId).HasColumnName("document_type_version_id");
            e.Property(x => x.EnableDynamicJsonDb).HasColumnName("enable_dynamic_json_db");
            e.Property(x => x.EnableExcelExport).HasColumnName("enable_excel_export");
            e.Property(x => x.ExcelTemplateId).HasColumnName("excel_template_id");
            e.Property(x => x.ExcelMappingJson).HasColumnName("excel_mapping_json");
            e.Property(x => x.UpdatedByActor).HasColumnName("updated_by_actor").HasMaxLength(128);
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
        });

        modelBuilder.Entity<Document>(e =>
        {
            e.ToTable("Documents", "dbo");
            e.HasKey(x => x.DocumentId);
            e.Property(x => x.RowSeq).HasColumnName("row_seq").ValueGeneratedOnAdd();
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentTypeId).HasColumnName("document_type_id");
            e.Property(x => x.DocumentTypeVersionId).HasColumnName("document_type_version_id");
            e.Property(x => x.OriginalFileName).HasColumnName("original_file_name").HasMaxLength(260);
            e.Property(x => x.ContentType).HasColumnName("content_type").HasMaxLength(100);
            e.Property(x => x.FileSizeBytes).HasColumnName("file_size_bytes");
            e.Property(x => x.Sha256).HasColumnName("sha256").HasMaxLength(64);
            e.Property(x => x.PageCount).HasColumnName("page_count");
            e.Property(x => x.StoragePath).HasColumnName("storage_path").HasMaxLength(512);
            e.Property(x => x.ReviewStatus).HasColumnName("review_status").HasMaxLength(32);
            e.Property(x => x.CurrentRevisionId).HasColumnName("current_revision_id");
            e.Property(x => x.LatestApprovedRevisionId).HasColumnName("latest_approved_revision_id");
            e.Property(x => x.RowVersion).HasColumnName("row_version").IsRowVersion();
            e.Property(x => x.CreatedByActor).HasColumnName("created_by_actor").HasMaxLength(128);
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
        });

        modelBuilder.Entity<ProcessingQueueItem>(e =>
        {
            e.ToTable("ProcessingQueueItems", "dbo");
            e.HasKey(x => x.JobId);
            e.Property(x => x.QueueSeq).HasColumnName("queue_seq").ValueGeneratedOnAdd();
            e.Property(x => x.JobId).HasColumnName("job_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.QueueLane).HasColumnName("queue_lane").HasMaxLength(16);
            e.Property(x => x.ProviderType).HasColumnName("provider_type").HasMaxLength(32);
            e.Property(x => x.ProcessingMode).HasColumnName("processing_mode").HasMaxLength(16);
            e.Property(x => x.ModelSnapshotJson).HasColumnName("model_snapshot_json");
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16);
            e.Property(x => x.CancelRequested).HasColumnName("cancel_requested");
            e.Property(x => x.ProgressStage).HasColumnName("progress_stage").HasMaxLength(32);
            e.Property(x => x.CurrentPage).HasColumnName("current_page");
            e.Property(x => x.TotalPages).HasColumnName("total_pages");
            e.Property(x => x.LeaseOwner).HasColumnName("lease_owner").HasMaxLength(128);
            e.Property(x => x.LeaseExpiresAt).HasColumnName("lease_expires_at");
            e.Property(x => x.ErrorCode).HasColumnName("error_code").HasMaxLength(64);
            e.Property(x => x.ErrorMessage).HasColumnName("error_message").HasMaxLength(2000);
            e.Property(x => x.AttemptNumber).HasColumnName("attempt_number");
            e.Property(x => x.ParentJobId).HasColumnName("parent_job_id");
            e.Property(x => x.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(128);
            e.Property(x => x.RequestedByActor).HasColumnName("requested_by_actor").HasMaxLength(128);
            e.Property(x => x.RequestedByRole).HasColumnName("requested_by_role").HasMaxLength(32);
            e.Property(x => x.EnqueuedAt).HasColumnName("enqueued_at");
            e.Property(x => x.StartedAt).HasColumnName("started_at");
            e.Property(x => x.CompletedAt).HasColumnName("completed_at");
        });

        modelBuilder.Entity<ExtractionRun>(e =>
        {
            e.ToTable("ExtractionRuns", "dbo");
            e.HasKey(x => x.RunId);
            e.Property(x => x.RowSeq).HasColumnName("row_seq").ValueGeneratedOnAdd();
            e.Property(x => x.RunId).HasColumnName("run_id");
            e.Property(x => x.JobId).HasColumnName("job_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.DocumentTypeVersionId).HasColumnName("document_type_version_id");
            e.Property(x => x.RunNumber).HasColumnName("run_number");
            e.Property(x => x.ProviderType).HasColumnName("provider_type").HasMaxLength(32);
            e.Property(x => x.ProcessingMode).HasColumnName("processing_mode").HasMaxLength(16);
            e.Property(x => x.OcrModel).HasColumnName("ocr_model").HasMaxLength(128);
            e.Property(x => x.LlmOrVisionModel).HasColumnName("llm_or_vision_model").HasMaxLength(128);
            e.Property(x => x.RunStatus).HasColumnName("run_status").HasMaxLength(16);
            e.Property(x => x.RawOcrText).HasColumnName("raw_ocr_text");
            e.Property(x => x.RawModelOutput).HasColumnName("raw_model_output");
            e.Property(x => x.ExtractedDataJson).HasColumnName("extracted_data_json");
            e.Property(x => x.ParseErrorMessage).HasColumnName("parse_error_message").HasMaxLength(2000);
            e.Property(x => x.ValidationIssuesJson).HasColumnName("validation_issues_json");
            e.Property(x => x.OcrDurationMs).HasColumnName("ocr_duration_ms");
            e.Property(x => x.LlmDurationMs).HasColumnName("llm_duration_ms");
            e.Property(x => x.TotalDurationMs).HasColumnName("total_duration_ms");
            e.Property(x => x.PromptTokens).HasColumnName("prompt_tokens");
            e.Property(x => x.CompletionTokens).HasColumnName("completion_tokens");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
        });

        modelBuilder.Entity<DocumentRevision>(e =>
        {
            e.ToTable("DocumentRevisions", "dbo");
            e.HasKey(x => x.RevisionId);
            e.Property(x => x.RowSeq).HasColumnName("row_seq").ValueGeneratedOnAdd();
            e.Property(x => x.RevisionId).HasColumnName("revision_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.DocumentTypeVersionId).HasColumnName("document_type_version_id");
            e.Property(x => x.RevisionNumber).HasColumnName("revision_number");
            e.Property(x => x.RevisionKind).HasColumnName("revision_kind").HasMaxLength(20);
            e.Property(x => x.SourceRunId).HasColumnName("source_run_id");
            e.Property(x => x.CompareLeftRunId).HasColumnName("compare_left_run_id");
            e.Property(x => x.CompareRightRunId).HasColumnName("compare_right_run_id");
            e.Property(x => x.FieldProvenanceJson).HasColumnName("field_provenance_json");
            e.Property(x => x.DataJson).HasColumnName("data_json");
            e.Property(x => x.IsValid).HasColumnName("is_valid");
            e.Property(x => x.ValidationErrorsJson).HasColumnName("validation_errors_json");
            e.Property(x => x.CreatedByActor).HasColumnName("created_by_actor").HasMaxLength(128);
            e.Property(x => x.CreatedByRole).HasColumnName("created_by_role").HasMaxLength(32);
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
        });

        modelBuilder.Entity<DynamicJsonRecord>(e =>
        {
            e.ToTable("DynamicJsonRecords", "dbo");
            e.HasKey(x => x.RecordId);
            e.Property(x => x.RowSeq).HasColumnName("row_seq").ValueGeneratedOnAdd();
            e.Property(x => x.RecordId).HasColumnName("record_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.DocumentTypeId).HasColumnName("document_type_id");
            e.Property(x => x.DocumentTypeVersionId).HasColumnName("document_type_version_id");
            e.Property(x => x.ApprovedRevisionId).HasColumnName("approved_revision_id");
            e.Property(x => x.SourceRunId).HasColumnName("source_run_id");
            e.Property(x => x.CommitVersion).HasColumnName("commit_version");
            e.Property(x => x.LastIdempotencyKey).HasColumnName("last_idempotency_key").HasMaxLength(128);
            e.Property(x => x.PayloadJson).HasColumnName("payload_json");
            e.Property(x => x.CommittedByActor).HasColumnName("committed_by_actor").HasMaxLength(128);
            e.Property(x => x.CommittedAt).HasColumnName("committed_at");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
        });

        modelBuilder.Entity<ExcelExportArtifact>(e =>
        {
            e.ToTable("ExcelExportArtifacts", "dbo");
            e.HasKey(x => x.ExportId);
            e.Property(x => x.RowSeq).HasColumnName("row_seq").ValueGeneratedOnAdd();
            e.Property(x => x.ExportId).HasColumnName("export_id");
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.DocumentTypeVersionId).HasColumnName("document_type_version_id");
            e.Property(x => x.ExcelTemplateId).HasColumnName("excel_template_id");
            e.Property(x => x.ApprovedRevisionId).HasColumnName("approved_revision_id");
            e.Property(x => x.RevisionNumber).HasColumnName("revision_number");
            e.Property(x => x.FileName).HasColumnName("file_name").HasMaxLength(260);
            e.Property(x => x.StoragePath).HasColumnName("storage_path").HasMaxLength(512);
            e.Property(x => x.FileSizeBytes).HasColumnName("file_size_bytes");
            e.Property(x => x.Sha256).HasColumnName("sha256").HasMaxLength(64);
            e.Property(x => x.CreatedByActor).HasColumnName("created_by_actor").HasMaxLength(128);
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
        });

        // [CRITICAL - Strata Phase 2.2 Mandatory Rule]
        // EF Core 7+ emits `INSERT ... OUTPUT` by default, which SQL Server rejects on
        // tables with triggers unless HasTrigger("TR_AuditEvents_AppendOnly") is declared.
        modelBuilder.Entity<AuditEvent>(e =>
        {
            e.ToTable("AuditEvents", "dbo", tb => tb.HasTrigger("TR_AuditEvents_AppendOnly"));
            e.HasKey(x => x.AuditEventId);
            e.Property(x => x.AuditEventId).HasColumnName("audit_event_id").ValueGeneratedOnAdd();
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.EntityType).HasColumnName("entity_type").HasMaxLength(64);
            e.Property(x => x.EntityId).HasColumnName("entity_id").HasMaxLength(128);
            e.Property(x => x.EventType).HasColumnName("event_type").HasMaxLength(64);
            e.Property(x => x.ActorId).HasColumnName("actor_id").HasMaxLength(128);
            e.Property(x => x.ActorRole).HasColumnName("actor_role").HasMaxLength(32);
            e.Property(x => x.CorrelationId).HasColumnName("correlation_id");
            e.Property(x => x.PayloadJson).HasColumnName("payload_json");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
        });

        modelBuilder.Entity<IdempotencyRecord>(e =>
        {
            e.ToTable("IdempotencyRecords", "dbo");
            e.HasKey(x => new { x.WorkspaceId, x.Scope, x.IdempotencyKey });
            e.Property(x => x.WorkspaceId).HasColumnName("workspace_id");
            e.Property(x => x.Scope).HasColumnName("scope").HasMaxLength(64);
            e.Property(x => x.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(128);
            e.Property(x => x.RequestHash).HasColumnName("request_hash").HasMaxLength(64);
            e.Property(x => x.ResponseStatusCode).HasColumnName("response_status_code");
            e.Property(x => x.ResponseBodyJson).HasColumnName("response_body_json");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.ExpiresAt).HasColumnName("expires_at");
        });
    }
}
