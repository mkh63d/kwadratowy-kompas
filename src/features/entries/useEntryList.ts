import { usePaginatedQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { EntryType } from "../../../convex/lib/enums";

const PAGE_SIZE = 20;

/** A load the reader is waiting for: the first one, or a press of the button. */
type Request = {
  type: EntryType | undefined;
  from: number;
  pressed: boolean;
  /** Set once the load is served. */
  added?: number;
};

const firstLoad = (type: EntryType | undefined): Request => ({
  type,
  from: 0,
  pressed: false,
});

function listArgs(type: EntryType | undefined) {
  return type === "news"
    ? ({
        type,
        sort: "published",
        order: "desc",
        includeSiteOnly: true,
      } as const)
    : { type, excludeNews: true, includeSiteOnly: true };
}

/** The news, or else the opportunities: every type, or the given one. */
export function useEntryList(type: EntryType | undefined) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.entries.queries.list,
    listArgs(type),
    { initialNumItems: PAGE_SIZE },
  );
  const [stored, setRequest] = useState(() => firstLoad(type));
  const request = stored.type === type ? stored : firstLoad(type);
  if (request !== stored) setRequest(request);

  const exhausted = status === "Exhausted";
  const served = request.added !== undefined;
  // The server filters after reading a page, so one can be short or empty. A served
  // load is not topped up again, unless live changes leave nothing to show.
  const filling =
    !exhausted &&
    (served ? results.length === 0 : results.length < request.from + PAGE_SIZE);

  useEffect(() => {
    if (filling && status === "CanLoadMore") loadMore(PAGE_SIZE);
  }, [filling, status, loadMore]);

  if (!served && !filling) {
    setRequest({ ...request, added: results.length - request.from });
  }
  // Or the old announcement would be read out again after the list refills itself.
  if (served && request.pressed && results.length === 0) {
    setRequest({ ...request, pressed: false });
  }

  const busy = status === "LoadingFirstPage" || filling;
  return {
    entries: results,
    busy,
    hasMore: !exhausted,
    /** Set once a `showMore` call has finished: where its entries start. */
    lastRequest:
      request.pressed && request.added !== undefined
        ? { from: request.from, added: request.added }
        : undefined,
    showMore: () => {
      if (!busy) setRequest({ type, from: results.length, pressed: true });
    },
  };
}
