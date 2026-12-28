import { ConvexError } from "convex/values";
import type { AppErrorCode } from "../../convex/lib/errors";

// A code added on the server fails the type check here until it is listed.
const APP_ERROR_CODES: Record<AppErrorCode, true> = {
  unauthenticated: true,
  forbidden: true,
  switch_off: true,
  not_found: true,
  invalid: true,
  conflict: true,
  rate_limited: true,
};

function isAppErrorCode(code: unknown): code is AppErrorCode {
  return typeof code === "string" && Object.hasOwn(APP_ERROR_CODES, code);
}

export function errorCodeOf(error: unknown): AppErrorCode | null {
  try {
    if (!(error instanceof ConvexError)) return null;
    const code = (error.data as { code?: unknown } | null | undefined)?.code;
    return isAppErrorCode(code) ? code : null;
  } catch {
    // Callers are already handling a failure; reading a hostile value must not add one.
    return null;
  }
}
