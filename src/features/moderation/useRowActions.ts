import { useRef, useState } from "react";
import { errorCodeOf } from "../../lib/errors";

export type Notice = { text: string; failed: boolean };

function messageFor(error: unknown) {
  const code = errorCodeOf(error);
  if (code === "conflict") return "Ta pozycja została już obsłużona.";
  if (code === "forbidden") {
    return "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.";
  }
  return "Coś poszło nie tak. Spróbuj ponownie.";
}

/**
 * One request at a time for each row. The state lives above the rows, because a
 * row is usually gone before the answer to its own action arrives.
 */
export function useRowActions() {
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);

  async function run(id: string, call: () => Promise<unknown>, done: string) {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setBusy(new Set(pending.current));
    // Emptied first, so that the same sentence is announced again.
    setNotice(null);
    try {
      await call();
      setNotice({ text: done, failed: false });
    } catch (error) {
      setNotice({ text: messageFor(error), failed: true });
    } finally {
      pending.current.delete(id);
      setBusy(new Set(pending.current));
    }
  }

  return { busy, notice, run };
}
