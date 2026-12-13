/**
 * Server-sent events (R-72, R-84).
 *
 * One place builds the wire format so the run stream and, later, the chat stream cannot drift
 * apart: a named event, one JSON payload, a blank line to terminate the frame, and comment
 * heartbeats that keep proxies from closing a quiet connection.
 */
export const SSE_HEARTBEAT_MS = 15_000;

const encoder = new TextEncoder();

export function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function sseComment(text = "ping"): string {
  // A comment line is ignored by every client and keeps the connection warm.
  return `: ${text}\n\n`;
}

export function sseBytes(chunk: string): Uint8Array {
  return encoder.encode(chunk);
}

export interface EventStreamOptions {
  requestId: string;
  headers?: Record<string, string>;
}

export function eventStreamResponse(
  stream: ReadableStream<Uint8Array>,
  options: EventStreamOptions,
): Response {
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      // Nginx and Caddy buffer responses by default; SSE must not be buffered.
      "x-accel-buffering": "no",
      "x-request-id": options.requestId,
      ...options.headers,
    },
  });
}
