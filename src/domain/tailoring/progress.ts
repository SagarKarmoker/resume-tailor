/**
 * Progress reporting (R-72, R-84).
 *
 * A run reports coarse, named stages rather than internal detail: node names, plain-language
 * messages and a percentage that never goes backwards. The same events feed the SSE stream and
 * the UI, so there is one vocabulary for "what is happening right now".
 */
export type TailoringNode =
  | "load_source"
  | "parse"
  | "analyze"
  | "propose"
  | "validate"
  | "repair"
  | "render"
  | "round_trip"
  | "store"
  | "done";

export interface ProgressEvent {
  node: TailoringNode;
  message: string;
  /** 0–100; non-decreasing within a single run. */
  pct: number;
}

export type ProgressSink = (event: ProgressEvent) => void;

/** Report a stage when a listener exists; unused sinks add no work to a synchronous caller. */
export function emitProgress(sink: ProgressSink | undefined, event: ProgressEvent): void {
  if (sink === undefined) return;
  sink(event);
}
