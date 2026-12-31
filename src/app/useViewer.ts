import {
  useConvexAuth,
  useQueries,
  type RequestForQueries,
} from "convex/react";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import type { Role } from "../../convex/lib/enums";

export type Viewer = {
  state: "unknown" | "signedOut" | "signedIn";
  role?: Role;
};

export function useViewer(): Viewer {
  const { isLoading, isAuthenticated } = useConvexAuth();
  // useQueries: a failed `me` must hide the role links, not take down the whole layout.
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated) {
      request.me = { query: api.accounts.queries.me, args: {} };
    }
    return request;
  }, [isAuthenticated]);
  const me = useQueries(queries).me as
    typeof api.accounts.queries.me._returnType | Error | undefined;
  if (isLoading) return { state: "unknown" };
  if (!isAuthenticated) return { state: "signedOut" };
  return {
    state: "signedIn",
    role: me instanceof Error ? undefined : me?.role,
  };
}
