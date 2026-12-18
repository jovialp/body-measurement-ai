import type { ErrorCode, ErrorResult, GuidanceCode } from "./types.js";

/** Type guard that tells error results apart from successful ones. */
export function isErrorResult(value: unknown): value is ErrorResult {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { success?: unknown }).success === false
  );
}

export function failure(
  code: ErrorCode,
  message: string,
  cause?: unknown,
  guidance?: GuidanceCode[],
): ErrorResult {
  const result: ErrorResult = { success: false, code, message };
  if (cause !== undefined) result.cause = cause;
  if (guidance && guidance.length > 0) result.guidance = guidance;
  return result;
}

/** `": <message>"` for an `Error` cause, so it can be appended to a sentence. */
export function reason(cause: unknown): string {
  return cause instanceof Error && cause.message ? `: ${cause.message}` : "";
}
