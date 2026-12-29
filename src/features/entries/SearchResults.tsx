import { useQuery } from "convex/react";
import { useId, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { EntryCard } from "./EntryCard";
import type { OpportunityType } from "./labels";
import { useNow } from "./useNow";

const LIMIT = 20;

export function SearchResults({
  query,
  type,
  pending,
}: {
  query: string;
  type: OpportunityType | undefined;
  /** The field already holds other text than `query`. */
  pending: boolean;
}) {
  const found = useQuery(
    api.entries.queries.search,
    query ? { query, type, limit: LIMIT, includeSiteOnly: true } : "skip",
  );
  const results = pending ? undefined : found;
  const now = useNow();
  const heading = useId();

  // The count is kept from the first answer, or live changes would repeat it.
  const search = JSON.stringify([query, type]);
  const [first, setFirst] = useState<{ search: string; count: number }>();
  if (found && first?.search !== search) {
    setFirst({ search, count: found.length });
  }
  const count = first?.search === search ? first.count : 0;

  return (
    <section aria-labelledby={heading} className="space-y-4">
      <h2 id={heading} className="text-xl font-bold">
        Wyniki wyszukiwania
      </h2>
      <div role="status">
        {!results && <p>Wczytuję…</p>}
        {results?.length === 0 && (
          <p className="wrap-break-word">
            Nic nie znaleźliśmy dla „{query}”. Spróbuj krótszego hasła.
          </p>
        )}
        {results && results.length > 0 && count > 0 && (
          <p className="sr-only">Znalezione wyniki: {count}.</p>
        )}
      </div>
      {results && results.length > 0 && (
        <ul aria-label="Wyniki wyszukiwania" className="space-y-4">
          {results.map((entry) => (
            <li key={entry.slug}>
              <EntryCard entry={entry} now={now} headingLevel={3} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
