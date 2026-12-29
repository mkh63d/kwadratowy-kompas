import { usePaginatedQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { OpportunityType } from "./labels";

const PAGE_SIZE = 20;

type Request = {
  type: OpportunityType | undefined;
  from: number;
  added?: number;
};

export function useOpportunities(type: OpportunityType | undefined) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.entries.queries.list,
    { type, excludeNews: true, includeSiteOnly: true },
    { initialNumItems: PAGE_SIZE },
  );
  const [request, setRequest] = useState<Request>();
  if (request && request.type !== type) setRequest(undefined);

  const target = (request?.from ?? 0) + PAGE_SIZE;
  const exhausted = status === "Exhausted";
  // The server filters after reading a page, so one can be short or empty.
  const filling = !exhausted && results.length < target;

  useEffect(() => {
    if (filling && status === "CanLoadMore") loadMore(PAGE_SIZE);
  }, [filling, status, loadMore]);

  if (request && request.added === undefined && !filling) {
    setRequest({ ...request, added: results.length - request.from });
  }

  const busy = status === "LoadingFirstPage" || filling;
  return {
    entries: results,
    busy,
    hasMore: !exhausted,
    /** Set once a `showMore` call has finished: where its entries start. */
    lastRequest:
      request?.added === undefined
        ? undefined
        : { from: request.from, added: request.added },
    showMore: () => {
      if (!busy) setRequest({ type, from: results.length });
    },
  };
}
