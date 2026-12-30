import type {
  MockScenario,
  ProviderType,
  QueueLane,
} from "./common";

export interface HealthResponse {
  status: "ok" | "degraded" | "unhealthy";
  db: { ok: boolean; latencyMs?: number };
  localOcr: { ok: boolean; version: string | null };
  localLlm: { state: "STOPPED" | "RUNNING" | "UNAVAILABLE"; model: string | null };
}

export interface WorkspaceDto {
  workspaceId: string;
  slug: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export interface CreateWorkspaceRequest {
  slug: string;
  name: string;
}

export interface ProviderCapabilitiesDto {
  providerType: ProviderType;
  queueLane: QueueLane;
  supportsOcrMode: boolean;
  supportsVisionMode: boolean;
  maxPagesPerDocument: number | null;
  requiresLocalLlmLifecycle: boolean;
}

export interface LocalCpuProviderSettings {
  ocrBaseUrl: string;
  llmBaseUrl: string;
  numCtx: number;
  maxTokens: number;
  temperature: number;
  threads: number;
  maxPages: number;
  idleUnloadSeconds: number;
  ocrTimeoutSecondsPerPage: number;
  llmTimeoutSecondsPerPage: number;
}

export interface MockFoundryProviderSettings {
  mockLatencyMs: number;
  mockScenario: MockScenario;
  ocrModel: string;
  visionModel: string;
  maxPages: number;
}

export interface AzureAiFoundryProviderSettings {
  endpoint: string;
  apiVersion: string;
  ocrDeployment: string;
  visionDeployment: string;
}

export interface ProviderSettingsDto {
  localCpu: LocalCpuProviderSettings;
  mockFoundry: MockFoundryProviderSettings;
  azureAiFoundry: AzureAiFoundryProviderSettings;
}

export interface WorkspaceProviderConfigDto {
  workspaceId: string;
  activeProvider: ProviderType;
  ocrModel: string | null;
  llmModel: string | null;
  visionModel: string | null;
  capabilities: ProviderCapabilitiesDto;
  settings: ProviderSettingsDto;
  hasSecretConfigured: boolean;
  updatedByActor: string;
  updatedAt: string;
  rowVersion: string;
}

export interface UpdateWorkspaceProviderConfigRequest {
  activeProvider: ProviderType;
  ocrModel: string | null;
  llmModel: string | null;
  visionModel: string | null;
  settings: ProviderSettingsDto;
  rowVersion: string;
}

export interface TestProviderConfigRequest {
  providerType?: ProviderType;
}

export interface ProviderDiagnosticItem {
  code: string;
  severity: "INFO" | "WARNING" | "ERROR";
  message: string;
}

export interface TestProviderConfigResponse {
  providerType: ProviderType;
  reachable: boolean;
  latencyMs: number;
  capabilities: ProviderCapabilitiesDto;
  diagnostics: ProviderDiagnosticItem[];
}
