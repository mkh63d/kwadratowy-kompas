import { useRef, useState } from "react";
import { errorCodeOf } from "../../lib/errors";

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
export function useRowActions(section: string) {
  const pending = useRef(new Set<string>());
  const own = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<string | null>(null);
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const [shownIn, setShownIn] = useState(section);
  if (shownIn !== section) {
    setShownIn(section);
    setDone(null);
    setFailures(new Map());
  }

  async function run(id: string, call: () => Promise<unknown>, text: string) {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    own.current.add(id);
    setBusy(new Set(pending.current));
    // Emptied first, so that the same sentence is announced again.
    setDone(null);
    setFailures((all) => new Map([...all].filter(([row]) => row !== id)));
    try {
      await call();
      setDone(text);
    } catch (error) {
      own.current.delete(id);
      setFailures((all) => new Map(all).set(id, messageFor(error)));
    } finally {
      pending.current.delete(id);
      setBusy(new Set(pending.current));
    }
  }

  return {
    busy,
    done,
    failures: [...failures],
    run,
    // Asked once, when the row has gone: a later removal is someone else's.
    isOwn: (id: string) => own.current.delete(id),
  };
}
