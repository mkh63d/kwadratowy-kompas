import { useAuthActions } from "@convex-dev/auth/react";
import { useRef, useState } from "react";

export const SIGN_OUT_FAILED = "Nie udało się wylogować. Spróbuj ponownie.";

export function useSignOut() {
  const { signOut } = useAuthActions();
  const [status, setStatus] = useState<"idle" | "busy" | "failed">("idle");
  const pending = useRef(false);

  /** Resolves to true when this call failed. */
  async function run() {
    if (pending.current) return;
    pending.current = true;
    setStatus("busy");
    try {
      await signOut();
      setStatus("idle");
    } catch {
      setStatus("failed");
      return true;
    } finally {
      pending.current = false;
    }
  }

  return {
    busy: status === "busy",
    failed: status === "failed",
    signOut: run,
  };
}
