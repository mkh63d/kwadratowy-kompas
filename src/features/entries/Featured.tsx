import { usePaginatedQuery } from "convex/react";
import { Component, useEffect, useId, type ReactNode } from "react";
import { api } from "../../../convex/_generated/api";
import { FeaturedCard } from "./FeaturedCard";
import type { OpportunityType } from "./labels";
import { useNow } from "./useNow";

const LIMIT = 3;
// More than is shown: flags that have expired but are still set cost no round trips.
const PAGE_SIZE = 20;

/** The section is optional: if its query fails, the page does without it. */
class Silent extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Nothing at all, heading included, until there is a featured opportunity. */
export function Featured({ type }: { type: OpportunityType | undefined }) {
  return (
    // Keyed, so that another type is another try.
    <Silent key={type ?? ""}>
      <Section type={type} />
    </Silent>
  );
}

function Section({ type }: { type: OpportunityType | undefined }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.entries.queries.list,
    { featured: true, type, excludeNews: true, includeSiteOnly: true },
    { initialNumItems: PAGE_SIZE },
  );
  const now = useNow();
  const heading = useId();
  const short = results.length < LIMIT;
  const shown = results.slice(0, LIMIT);

  // The server filters after reading a page, so one can be short or empty.
  useEffect(() => {
    if (short && status === "CanLoadMore") loadMore(PAGE_SIZE);
  }, [short, status, loadMore]);

  if (shown.length === 0) return null;
  return (
    <section aria-labelledby={heading}>
      <h2 id={heading} className="sr-only">
        Wyróżnione
      </h2>
      {/* From `md`, as many equal columns as there are cards. */}
      <ul
        aria-label="Wyróżnione okazje"
        className="gap-cards narrow:grid-cols-1 grid grid-cols-2 md:auto-cols-fr md:grid-flow-col md:grid-cols-none"
      >
        {shown.map((entry, index) => (
          <FeaturedCard
            key={entry.slug}
            entry={entry}
            now={now}
            // A lone second card would leave half a row empty.
            wide={index === 0 || shown.length === 2}
          />
        ))}
      </ul>
    </section>
  );
}
