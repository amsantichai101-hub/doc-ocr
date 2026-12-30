"use client";

import * as React from "react";
import {
  ROLE_DESCRIPTORS,
  type ActorContext,
  type ActorRole,
  type QueueJobDto,
  type WorkspaceDto,
  type WorkspaceProviderConfigDto,
} from "@/lib/contracts";
import {
  getApiClient,
  getConfiguredApiMode,
  SEED_IDS,
  type ApiMode,
  type DocOcrApiClient,
} from "@/lib/api";

export interface QueueStatusSummary {
  processingCount: number;
  queuedCount: number;
  transport: "sse" | "polling";
}

export interface WorkspaceContextValue {
  apiClient: DocOcrApiClient;
  apiMode: ApiMode;
  actorContext: ActorContext;
  workspaces: WorkspaceDto[];
  activeWorkspace: WorkspaceDto | null;
  providerConfig: WorkspaceProviderConfigDto | null;
  queueSummary: QueueStatusSummary;
  isLoadingContext: boolean;
  setWorkspaceId: (workspaceId: string) => void;
  setActorRole: (role: ActorRole) => void;
  refreshWorkspaceState: () => Promise<void>;
  canManageWorkspace: boolean;
  canOperateDocuments: boolean;
  isReadOnlyViewer: boolean;
  canCancelJob: (requestedByActor: string) => boolean;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(null);

const STORAGE_KEY_ROLE = "doc-ocr.actorRole";
const STORAGE_KEY_WORKSPACE = "doc-ocr.workspaceId";

function isActorRole(value: string | null): value is ActorRole {
  return (
    value === "WORKSPACE_ADMIN" || value === "OPERATOR" || value === "VIEWER"
  );
}

export function WorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const apiMode = React.useMemo(() => getConfiguredApiMode(), []);
  const apiClient = React.useMemo(() => getApiClient(apiMode), [apiMode]);

  const [workspaceId, setWorkspaceIdState] = React.useState<string>(
    SEED_IDS.WORKSPACE_DEFAULT
  );
  const [actorRole, setActorRoleState] =
    React.useState<ActorRole>("WORKSPACE_ADMIN");
  const [workspaces, setWorkspaces] = React.useState<WorkspaceDto[]>([]);
  const [providerConfig, setProviderConfig] =
    React.useState<WorkspaceProviderConfigDto | null>(null);
  const [jobsById, setJobsById] = React.useState<Record<string, QueueJobDto>>(
    {}
  );
  const [transport, setTransport] = React.useState<"sse" | "polling">("sse");
  const [isLoadingContext, setIsLoadingContext] = React.useState<boolean>(true);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const savedRole = window.localStorage.getItem(STORAGE_KEY_ROLE);
    if (isActorRole(savedRole)) {
      setActorRoleState(savedRole);
    }
    const savedWorkspace = window.localStorage.getItem(STORAGE_KEY_WORKSPACE);
    if (savedWorkspace) {
      setWorkspaceIdState(savedWorkspace);
    }
  }, []);

  const actorContext: ActorContext = React.useMemo(
    () => ({
      workspaceId,
      actorRole,
      actorId: ROLE_DESCRIPTORS[actorRole].defaultActorId,
    }),
    [workspaceId, actorRole]
  );

  const setWorkspaceId = React.useCallback((nextId: string) => {
    setWorkspaceIdState(nextId);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY_WORKSPACE, nextId);
    }
  }, []);

  const setActorRole = React.useCallback((nextRole: ActorRole) => {
    setActorRoleState(nextRole);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY_ROLE, nextRole);
    }
  }, []);

  const refreshWorkspaceState = React.useCallback(async () => {
    setIsLoadingContext(true);
    try {
      const wsList = await apiClient.listWorkspaces();
      setWorkspaces(wsList);

      const resolvedWorkspaceId = wsList.some(
        (w) => w.workspaceId === actorContext.workspaceId
      )
        ? actorContext.workspaceId
        : (wsList[0]?.workspaceId ?? actorContext.workspaceId);

      if (resolvedWorkspaceId !== actorContext.workspaceId) {
        setWorkspaceIdState(resolvedWorkspaceId);
      }

      const resolvedCtx: ActorContext = {
        ...actorContext,
        workspaceId: resolvedWorkspaceId,
      };

      const [cfg, jobs] = await Promise.all([
        apiClient.getProviderConfig(resolvedCtx, resolvedWorkspaceId),
        apiClient.listJobs(resolvedCtx),
      ]);

      setProviderConfig(cfg);
      const nextMap: Record<string, QueueJobDto> = {};
      for (const job of jobs) {
        nextMap[job.jobId] = job;
      }
      setJobsById(nextMap);
    } catch {
      // Keep shell resilient if backend is temporarily offline in live mode
    } finally {
      setIsLoadingContext(false);
    }
  }, [apiClient, actorContext]);

  React.useEffect(() => {
    void refreshWorkspaceState();
  }, [refreshWorkspaceState]);

  React.useEffect(() => {
    const unsubscribe = apiClient.subscribeJobStream(actorContext, {
      onTransportChange: (nextTransport) => setTransport(nextTransport),
      onEvent: (event) => {
        if (event.event === "queue.positions_updated") {
          setJobsById((prev) => {
            const next = { ...prev };
            for (const entry of event.data.positions) {
              const existing = next[entry.jobId];
              if (existing) {
                next[entry.jobId] = {
                  ...existing,
                  queuePosition: entry.queuePosition,
                };
              }
            }
            return next;
          });
          return;
        }
        const job = event.data;
        setJobsById((prev) => ({
          ...prev,
          [job.jobId]: job,
        }));
      },
    });
    return unsubscribe;
  }, [apiClient, actorContext]);

  const queueSummary = React.useMemo<QueueStatusSummary>(() => {
    let processingCount = 0;
    let queuedCount = 0;
    for (const job of Object.values(jobsById)) {
      if (job.status === "PROCESSING") processingCount += 1;
      else if (job.status === "QUEUED") queuedCount += 1;
    }
    return { processingCount, queuedCount, transport };
  }, [jobsById, transport]);

  const activeWorkspace = React.useMemo(
    () =>
      workspaces.find((w) => w.workspaceId === actorContext.workspaceId) ??
      null,
    [workspaces, actorContext.workspaceId]
  );

  const canManageWorkspace = actorRole === "WORKSPACE_ADMIN";
  const canOperateDocuments =
    actorRole === "WORKSPACE_ADMIN" || actorRole === "OPERATOR";
  const isReadOnlyViewer = actorRole === "VIEWER";

  const canCancelJob = React.useCallback(
    (requestedByActor: string) => {
      if (actorRole === "WORKSPACE_ADMIN") return true;
      if (actorRole === "OPERATOR") {
        return requestedByActor === actorContext.actorId;
      }
      return false;
    },
    [actorRole, actorContext.actorId]
  );

  const value = React.useMemo<WorkspaceContextValue>(
    () => ({
      apiClient,
      apiMode,
      actorContext,
      workspaces,
      activeWorkspace,
      providerConfig,
      queueSummary,
      isLoadingContext,
      setWorkspaceId,
      setActorRole,
      refreshWorkspaceState,
      canManageWorkspace,
      canOperateDocuments,
      isReadOnlyViewer,
      canCancelJob,
    }),
    [
      apiClient,
      apiMode,
      actorContext,
      workspaces,
      activeWorkspace,
      providerConfig,
      queueSummary,
      isLoadingContext,
      setWorkspaceId,
      setActorRole,
      refreshWorkspaceState,
      canManageWorkspace,
      canOperateDocuments,
      isReadOnlyViewer,
      canCancelJob,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within WorkspaceProvider");
  }
  return ctx;
}
