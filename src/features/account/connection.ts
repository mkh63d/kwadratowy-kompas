// The client gives a dropped request no code or class of its own, only this text.
const LOST = "Connection lost while action was in flight";

/** True when no answer came, so the failure says nothing about what was sent. */
export function isConnectionLost(error: unknown): boolean {
  return error instanceof Error && error.message.includes(LOST);
}
