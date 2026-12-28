import { useConvexConnectionState, useQueries } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../convex/_generated/api";

const CONNECTION_TIMEOUT_MS = 10_000;

export function BackendStatus() {
  // useQueries returns a failed query as a value; useQuery would throw and take the page down.
  const queries = useMemo(
    () => ({ ping: { query: api.health.queries.ping, args: {} } }),
    [],
  );
  const { ping } = useQueries(queries);
  const answered = ping !== undefined && !(ping instanceof Error);
  const { isWebSocketConnected } = useConvexConnectionState();
  // A cached answer outlives the connection, so the socket is checked as well.
  const lost = !answered || !isWebSocketConnected;
  const [timedOut, setTimedOut] = useState(false);
  // Every new loss gets its own grace period.
  if (timedOut && !lost) setTimedOut(false);

  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => setTimedOut(true), CONNECTION_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [lost]);

  // The live region stays mounted: screen readers often skip one that appears with its text.
  return (
    <div role="status">
      {timedOut && lost && (
        <p className="border-b border-amber-300 bg-amber-100 px-4 py-2 text-sm text-amber-900">
          Nie możemy połączyć się z serwerem. Część treści może się nie wczytać.
        </p>
      )}
    </div>
  );
}
