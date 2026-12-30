import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useParams } from "react-router";
import type { ArchiveReason } from "../../../convex/lib/enums";
import { PageHeading } from "../../components/ui/PageHeading";
import { getEnv } from "../../lib/env";
import {
  EntryBigText,
  EntryBody,
  EntryFacts,
  EntryKind,
  EntrySummary,
} from "./EntryDetails";
import { factsOf } from "./cardData";
import { RowPlaceholders } from "./EntryRows";
import { EntryView, type EntryData } from "./EntryView";
import { httpsUrl } from "./httpsUrl";
import { QueryBoundary } from "./QueryBoundary";

const ARCHIVE_NOTICES: Record<ArchiveReason, string> = {
  expired: "Ten wpis jest już nieaktualny: termin minął.",
  cancelled: "Odwołane przez organizatora.",
  manual: "Ten wpis jest w archiwum.",
};

/** Calls `onLost` when the content is removed while it holds the focus. */
function Cards({
  onLost,
  children,
}: {
  onLost: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element?.contains(document.activeElement)) onLost();
    };
  }, [onLost]);
  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}

export function EntryPage() {
  const slug = useParams().slug ?? "";
  const [data, setData] = useState<EntryData>();
  const page = useRef<HTMLElement>(null);
  const focusNearby = useCallback(() => {
    // A failed query leaves its message, so the focus goes there.
    const failed = page.current
      ?.querySelector('[role="alert"]')
      ?.closest<HTMLElement>('[tabindex="-1"]');
    (failed ?? page.current?.querySelector("h1"))?.focus();
  }, []);

  const offline = getEnv().convexUrl === undefined;
  const entry = data?.entry;
  const now = data?.now ?? 0;
  const loading = data !== undefined && entry === undefined;
  const title = entry === null ? "Wpis niedostępny" : (entry?.title ?? "Wpis");
  const columns =
    entry && (factsOf(entry).length > 0 || httpsUrl(entry.url))
      ? "desk:grid-cols-[minmax(0,1fr)_25rem] desk:grid-rows-[auto_1fr]"
      : "";

  return (
    <section ref={page} className="space-y-4">
      <p>
        <Link to="/" className="link-block">
          <svg
            aria-hidden="true"
            viewBox="0 0 10 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            className="mr-2 inline h-4 w-2.5"
          >
            <path d="M8.5 1.5 2 8l6.5 6.5" />
          </svg>
          Okazje
        </Link>
      </p>
      {/* Stays mounted: screen readers often skip a region that appears with its text. */}
      {!offline && (
        <div role="status" className="empty:mb-0">
          {loading && <p>Wczytuję…</p>}
          {entry === null && <p>Ten wpis jest niedostępny.</p>}
          {entry?.archived && (
            <p className="on-paper rounded-field border px-4 py-2 font-bold">
              {ARCHIVE_NOTICES[entry.archiveReason ?? "manual"]}
            </p>
          )}
        </div>
      )}
      <article
        className={`gap-cards desk:items-start grid wrap-break-word ${columns}`}
      >
        <header
          className={`rounded-card bg-card p-card desk:col-start-1 flex min-w-0 flex-col justify-between forced-colors:border [&_[role=alert]]:pt-4 [&_[role=alert]>div]:p-0 ${entry ? "desk:min-h-105" : ""} ${loading ? "desk:pt-64 pt-40 md:pt-56" : ""}`}
        >
          {entry && <EntryKind entry={entry} now={now} />}
          <div>
            {entry && <EntryBigText entry={entry} now={now} />}
            <PageHeading title={title} />
            {entry && <EntrySummary entry={entry} />}
            {entry === null && (
              <p>
                <Link to="/" className="link-block">
                  Zobacz aktualne okazje
                </Link>
              </p>
            )}
            {offline ? (
              <p className="mt-4">
                Ta strona potrzebuje połączenia z serwerem.
              </p>
            ) : (
              <QueryBoundary
                resetKey={slug}
                retryTarget={() => page.current?.querySelector("h1")}
              >
                <EntryView slug={slug} onData={setData} />
              </QueryBoundary>
            )}
          </div>
        </header>
        {entry && (
          <Cards onLost={focusNearby}>
            <EntryFacts entry={entry} />
            <EntryBody entry={entry} />
          </Cards>
        )}
      </article>
      {loading && <RowPlaceholders />}
    </section>
  );
}
