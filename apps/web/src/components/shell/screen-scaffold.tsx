"use client";

import { useWorkspace } from "@/providers/workspace-context";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface ScreenScaffoldProps {
  screenNumber: string;
  title: string;
  routePattern: string;
  ownerNote: string;
  endpoints: string[];
  documentId?: string;
}

export function ScreenScaffold({
  screenNumber,
  title,
  routePattern,
  ownerNote,
  endpoints,
  documentId,
}: ScreenScaffoldProps) {
  const { actorContext, apiMode, providerConfig } = useWorkspace();

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          <p className="font-mono text-xs text-muted-foreground">
            {routePattern}
            {documentId ? ` (id=${documentId})` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">Screen {screenNumber}</Badge>
          <Badge variant={apiMode === "live" ? "success" : "info"}>
            API: {apiMode.toUpperCase()}
          </Badge>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Phase 3.1 Scaffold Ready for Loom (3.3)</CardTitle>
          <CardDescription>{ownerNote}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="rounded-md bg-subtle p-3 font-mono text-foreground">
            <div>workspaceId: {actorContext.workspaceId}</div>
            <div>actorRole: {actorContext.actorRole}</div>
            <div>actorId: {actorContext.actorId}</div>
            <div>
              activeProvider: {providerConfig?.activeProvider ?? "loading..."}
            </div>
          </div>

          <div>
            <p className="mb-1.5 font-semibold text-foreground">
              Bound DocOcrApiClient Methods:
            </p>
            <ul className="list-inside list-disc space-y-1 font-mono text-muted-foreground">
              {endpoints.map((ep) => (
                <li key={ep}>{ep}</li>
              ))}
            </ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
