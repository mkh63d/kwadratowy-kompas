import { usePaginatedQuery } from "convex/react";
import { useEffect, useId } from "react";
import { api } from "../../../convex/_generated/api";
import { EntryCard } from "./EntryCard";
import type { OpportunityType } from "./labels";
import { useNow } from "./useNow";

const LIMIT = 3;

/** Nothing at all, heading included, until there is a featured opportunity. */
export function Featured({ type }: { type: OpportunityType | undefined }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.entries.queries.list,
    { featured: true, type, excludeNews: true, includeSiteOnly: true },
    { initialNumItems: LIMIT },
  );
  const now = useNow();
  const heading = useId();
  const short = results.length < LIMIT;

  // The server filters after reading a page, so one can be short or empty.
  useEffect(() => {
    if (short && status === "CanLoadMore") loadMore(LIMIT);
  }, [short, status, loadMore]);

  if (results.length === 0) return null;
  return (
    <section aria-labelledby={heading} className="space-y-4">
      <h2 id={heading} className="text-xl font-bold">
        Wyróżnione
      </h2>
      <ul aria-label="Wyróżnione okazje" className="space-y-4">
        {results.slice(0, LIMIT).map((entry) => (
          <li key={entry.slug}>
            <EntryCard entry={entry} now={now} headingLevel={3} />
          </li>
        ))}
      </ul>
    </section>
  );
}
