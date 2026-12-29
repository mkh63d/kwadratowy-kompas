import { useEffect, useRef } from "react";
import { Button } from "../../components/ui/Button";
import { EntryCard } from "./EntryCard";
import type { OpportunityType } from "./labels";
import { useNow } from "./useNow";
import { useOpportunities } from "./useOpportunities";

export function OpportunityList({
  type,
  onShowAll,
}: {
  type: OpportunityType | undefined;
  onShowAll: () => void;
}) {
  const { entries, busy, hasMore, lastRequest, showMore } =
    useOpportunities(type);
  const now = useNow();
  const list = useRef<HTMLUListElement>(null);
  const empty = !busy && !hasMore && entries.length === 0;
  const from = lastRequest?.from;

  const handled = useRef<number>(undefined);
  useEffect(() => {
    // Once per request: the list may also end later, long after the press.
    if (handled.current === from) return;
    handled.current = from;
    if (from === undefined || hasMore) return;
    // The button is gone. Focus is on an ancestor of the list unless the reader moved on.
    if (!document.activeElement?.contains(list.current)) return;
    const links = list.current?.querySelectorAll<HTMLElement>("h2 a");
    links?.[Math.min(from, links.length - 1)]?.focus();
  }, [from, hasMore]);

  let announcement = "";
  if (lastRequest) {
    announcement =
      lastRequest.added > 0
        ? `Wczytano kolejne okazje: ${lastRequest.added}.`
        : "Nie ma więcej okazji.";
  }

  return (
    <div className="space-y-4">
      {entries.length > 0 && (
        <ul ref={list} aria-label="Okazje" className="space-y-4">
          {entries.map((entry) => (
            <li key={entry.slug}>
              <EntryCard entry={entry} now={now} />
            </li>
          ))}
        </ul>
      )}
      {/* Stays mounted: screen readers often skip a region that appears with its text. */}
      <div role="status">
        {busy && <p>Wczytuję…</p>}
        {empty && (
          <p>
            {type
              ? "Brak okazji tego typu."
              : "Nie ma teraz otwartych okazji. Zajrzyj wkrótce."}
          </p>
        )}
        {!busy && !empty && <p className="sr-only">{announcement}</p>}
      </div>
      {empty && type && (
        <Button variant="secondary" onClick={onShowAll}>
          Pokaż wszystkie
        </Button>
      )}
      {entries.length > 0 && hasMore && (
        <Button
          variant="secondary"
          aria-busy={busy}
          aria-disabled={busy}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onClick={showMore}
        >
          Pokaż więcej
        </Button>
      )}
    </div>
  );
}
