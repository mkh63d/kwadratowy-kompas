import { useQuery } from "convex/react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../../../convex/_generated/api";
import type { ArchiveReason } from "../../../convex/lib/enums";
import { EntryDetails } from "./EntryDetails";
import { useNow } from "./useNow";

const ARCHIVE_NOTICES: Record<ArchiveReason, string> = {
  expired: "Ten wpis jest już nieaktualny: termin minął.",
  cancelled: "Odwołane przez organizatora.",
  manual: "Ten wpis jest w archiwum.",
};

/** Calls `onLost` when the returned element is removed while it holds the focus. */
function useLostFocus(onLost: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onLost);
  useLayoutEffect(() => {
    latest.current = onLost;
  });
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element?.contains(document.activeElement)) latest.current();
    };
  }, []);
  return ref;
}

function Found({
  onLostFocus,
  children,
}: {
  onLostFocus: () => void;
  children: ReactNode;
}) {
  return <div ref={useLostFocus(onLostFocus)}>{children}</div>;
}

export function EntryView({
  slug,
  onTitle,
  onLostFocus,
}: {
  slug: string;
  onTitle: (title: string | undefined) => void;
  onLostFocus: () => void;
}) {
  const entry = useQuery(api.entries.queries.getBySlug, {
    slug,
    includeSiteOnly: true,
  });
  const now = useNow();

  const title = entry === null ? "Wpis niedostępny" : entry?.title;
  useEffect(() => {
    onTitle(title);
    return () => onTitle(undefined);
  }, [title, onTitle]);

  return (
    <div className="space-y-4">
      {/* Stays mounted: screen readers often skip a region that appears with its text. */}
      <div role="status">
        {entry === undefined && <p>Wczytuję…</p>}
        {entry === null && <p>Ten wpis jest niedostępny.</p>}
        {entry?.archived && (
          <p className="rounded-md border border-amber-300 bg-amber-100 px-4 py-2 text-amber-900">
            {ARCHIVE_NOTICES[entry.archiveReason ?? "manual"]}
          </p>
        )}
      </div>
      {entry === null && (
        <p>
          <Link
            to="/"
            className="rounded text-indigo-600 underline focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            Zobacz aktualne okazje
          </Link>
        </p>
      )}
      {entry && (
        <Found onLostFocus={onLostFocus}>
          <EntryDetails entry={entry} now={now} />
        </Found>
      )}
    </div>
  );
}
