import { useQueries } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { useEffect, useMemo, useState } from "react";

const ANSWER_TIMEOUT_MS = 10_000;

// Not the generated `api`: its types pull convex/ into tsconfig.app.json, which rejects those sources.
const PING = makeFunctionReference<
  "query",
  Record<string, never>,
  { ok: true }
>("health/queries:ping");

export function BackendStatus() {
  // useQueries returns a failed query as a value; useQuery would throw and take the page down.
  const queries = useMemo(() => ({ ping: { query: PING, args: {} } }), []);
  const { ping } = useQueries(queries);
  const answered = ping !== undefined && !(ping instanceof Error);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (answered) return;
    const timer = setTimeout(() => setTimedOut(true), ANSWER_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [answered]);

  // The live region stays mounted: screen readers often skip one that appears with its text.
  return (
    <div role="status">
      {timedOut && !answered && (
        <p className="border-b border-amber-300 bg-amber-100 px-4 py-2 text-sm text-amber-900">
          Nie możemy połączyć się z serwerem. Część treści może się nie wczytać.
        </p>
      )}
    </div>
  );
}
