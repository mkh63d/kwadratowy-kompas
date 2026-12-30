import type { Ref } from "react";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { EntryRow } from "./EntryRow";

const BLOCK = "rounded-card bg-card divide-line divide-y overflow-hidden";

export function EntryRows({
  label,
  entries,
  now,
  ref,
}: {
  label: string;
  entries: PublicEntry[];
  now: number;
  ref?: Ref<HTMLUListElement>;
}) {
  return (
    <ul ref={ref} aria-label={label} className={BLOCK}>
      {entries.map((entry) => (
        <EntryRow key={entry.slug} entry={entry} now={now} />
      ))}
    </ul>
  );
}

/**
 * A still shape in place of rows that are on their way. Only one: after Back, a
 * taller page lets the browser restore an old position that hides the focused heading.
 */
export function RowPlaceholders() {
  return (
    <div aria-hidden="true" className={BLOCK}>
      <div className="px-4 py-4">
        <div className="bg-raised h-3.5 w-3/4 rounded-full" />
        <div className="bg-raised mt-4 h-3.5 w-1/2 rounded-full" />
      </div>
    </div>
  );
}
