import { useEffect, useRef, type ReactNode } from "react";
import type { EntryType } from "../../../convex/lib/enums";
import { Button } from "../../components/ui/Button";
import { EntryCard } from "./EntryCard";
import { EntryRows, RowPlaceholders } from "./EntryRows";
import { useNow } from "./useNow";
import { useEntryList } from "./useEntryList";

export type ListCopy = {
  label: string;
  empty: string;
  added: (count: number) => string;
  noMore: string;
};

export function EntryList({
  type,
  copy,
  emptyAction,
  rows = false,
}: {
  type: EntryType | undefined;
  copy: ListCopy;
  emptyAction?: ReactNode;
  /** One block of rows, with placeholders and the empty text on a card. */
  rows?: boolean;
}) {
  const { entries, busy, hasMore, lastRequest, showMore } = useEntryList(type);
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
    const links = list.current?.querySelectorAll<HTMLElement>(":is(h2, h3) a");
    links?.[Math.min(from, links.length - 1)]?.focus();
  }, [from, hasMore]);

  let announcement = "";
  if (lastRequest) {
    announcement =
      lastRequest.added > 0 ? copy.added(lastRequest.added) : copy.noMore;
  }

  return (
    <div className="space-y-4">
      {entries.length > 0 &&
        (rows ? (
          <EntryRows
            ref={list}
            label={copy.label}
            entries={entries}
            now={now}
          />
        ) : (
          <ul ref={list} aria-label={copy.label} className="space-y-4">
            {entries.map((entry) => (
              <li key={entry.slug}>
                <EntryCard entry={entry} now={now} />
              </li>
            ))}
          </ul>
        ))}
      {/* Not `Card`: swapping elements would mount the status region anew. */}
      <div
        className={`space-y-4 ${rows && empty ? "rounded-card bg-card p-card" : ""}`}
      >
        {/* Stays mounted: screen readers often skip a region that appears with its text. */}
        <div role="status">
          {busy && <p>Wczytuję…</p>}
          {empty && <p>{copy.empty}</p>}
          {!busy && !empty && <p className="sr-only">{announcement}</p>}
        </div>
        {empty && emptyAction}
      </div>
      {rows && busy && entries.length === 0 && <RowPlaceholders />}
      {entries.length > 0 && hasMore && (
        <Button
          variant="secondary"
          aria-busy={busy}
          aria-disabled={busy}
          onClick={showMore}
        >
          Pokaż więcej
        </Button>
      )}
    </div>
  );
}
