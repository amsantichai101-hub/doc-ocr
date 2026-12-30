import type {
  JobStreamEvent,
  QueueJobDto,
  QueueLane,
} from "@/lib/contracts";

interface RawSseMessage {
  event: string;
  data: string;
}

const JOB_EVENT_NAMES = new Set<string>([
  "job.queued",
  "job.started",
  "job.progress",
  "job.completed",
  "job.failed",
  "job.cancelled",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isQueueJobDto(value: unknown): value is QueueJobDto {
  return (
    isRecord(value) &&
    typeof value.jobId === "string" &&
    typeof value.documentId === "string" &&
    typeof value.status === "string" &&
    typeof value.queueLane === "string"
  );
}

function isPositionsPayload(
  value: unknown
): value is {
  lane: QueueLane;
  positions: Array<{ jobId: string; queuePosition: number }>;
} {
  if (!isRecord(value)) return false;
  if (value.lane !== "LOCAL_CPU" && value.lane !== "FOUNDRY") return false;
  if (!Array.isArray(value.positions)) return false;
  return value.positions.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.jobId === "string" &&
      typeof entry.queuePosition === "number"
  );
}

export function decodeJobStreamEvent(
  raw: RawSseMessage
): JobStreamEvent | null {
  if (!raw.data.trim()) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.data);
  } catch {
    return null;
  }

  if (JOB_EVENT_NAMES.has(raw.event) && isQueueJobDto(parsed)) {
    switch (raw.event) {
      case "job.queued":
        return { event: "job.queued", data: parsed };
      case "job.started":
        return { event: "job.started", data: parsed };
      case "job.progress":
        return { event: "job.progress", data: parsed };
      case "job.completed":
        return { event: "job.completed", data: parsed };
      case "job.failed":
        return { event: "job.failed", data: parsed };
      case "job.cancelled":
        return { event: "job.cancelled", data: parsed };
      default:
        return null;
    }
  }

  if (raw.event === "queue.positions_updated" && isPositionsPayload(parsed)) {
    return {
      event: "queue.positions_updated",
      data: parsed,
    };
  }

  return null;
}

/**
 * Parses a fetch() ReadableStream<Uint8Array> containing text/event-stream frames.
 * Used instead of browser EventSource because EventSource cannot attach custom
 * X-Workspace-Id / X-Actor-Role / X-Actor-Id headers (Blueprint Section 6.2).
 */
export async function consumeSseStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: JobStreamEvent) => void,
  signal: AbortSignal
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let currentEvent = "message";
  let dataLines: string[] = [];

  const flushMessage = (): void => {
    if (dataLines.length === 0) {
      currentEvent = "message";
      return;
    }
    const decoded = decodeJobStreamEvent({
      event: currentEvent,
      data: dataLines.join("\n"),
    });
    if (decoded) {
      onEvent(decoded);
    }
    currentEvent = "message";
    dataLines = [];
  };

  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) {
        flushMessage();
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (line === "") {
          flushMessage();
          continue;
        }
        // SSE comment / heartbeat (e.g. ": heartbeat")
        if (line.startsWith(":")) {
          continue;
        }
        const colonIdx = line.indexOf(":");
        const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
        let fieldValue = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
        if (fieldValue.startsWith(" ")) {
          fieldValue = fieldValue.slice(1);
        }

        if (field === "event") {
          currentEvent = fieldValue;
        } else if (field === "data") {
          dataLines.push(fieldValue);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
