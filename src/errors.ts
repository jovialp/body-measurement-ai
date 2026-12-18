import type { ErrorCode, ErrorResult } from "./types.js";

/** Type guard that tells error results apart from successful ones. */
export function isErrorResult(value: unknown): value is ErrorResult {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { success?: unknown }).success === false
  );
}

export function failure(code: ErrorCode, message: string, cause?: unknown): ErrorResult {
  return cause === undefined
    ? { success: false, code, message }
    : { success: false, code, message, cause };
}

/** `": <message>"` for an `Error` cause, so it can be appended to a sentence. */
export function reason(cause: unknown): string {
  return cause instanceof Error && cause.message ? `: ${cause.message}` : "";
}
