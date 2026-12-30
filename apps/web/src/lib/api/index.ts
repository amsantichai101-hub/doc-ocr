import type { ApiMode, DocOcrApiClient } from "./client";
import { LiveDocOcrApiClient } from "./live-client";
import { MockDocOcrApiClient } from "./mock-client";

export * from "./client";
export * from "./sse-parser";
export * from "./validation";
export { SEED_IDS, getProviderCapabilities } from "./mock-seed";
export { LiveDocOcrApiClient } from "./live-client";
export { MockDocOcrApiClient } from "./mock-client";

const DEFAULT_API_BASE_URL = "http://127.0.0.1:5000/api/v1";

export function getConfiguredApiMode(): ApiMode {
  const raw = process.env.NEXT_PUBLIC_API_MODE?.trim().toLowerCase();
  return raw === "live" ? "live" : "mock";
}

export function getConfiguredApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_API_BASE_URL;
}

let cachedMockClient: MockDocOcrApiClient | null = null;
let cachedLiveClient: LiveDocOcrApiClient | null = null;

export function getApiClient(overrideMode?: ApiMode): DocOcrApiClient {
  const mode = overrideMode ?? getConfiguredApiMode();
  if (mode === "live") {
    if (!cachedLiveClient) {
      cachedLiveClient = new LiveDocOcrApiClient(getConfiguredApiBaseUrl());
    }
    return cachedLiveClient;
  }
  if (!cachedMockClient) {
    cachedMockClient = new MockDocOcrApiClient();
  }
  return cachedMockClient;
}
