import { useCallback, useRef, useState } from "react";
import { useParams } from "react-router";
import { PageHeading } from "../../components/ui/PageHeading";
import { getEnv } from "../../lib/env";
import { EntryView } from "./EntryView";
import { QueryBoundary } from "./QueryBoundary";

export function EntryPage() {
  const slug = useParams().slug ?? "";
  const [title, setTitle] = useState<string>();
  const page = useRef<HTMLElement>(null);
  const focusHeading = useCallback(() => {
    page.current?.querySelector("h1")?.focus();
  }, []);
  return (
    <section ref={page} className="mx-auto max-w-3xl space-y-4">
      <PageHeading title={title ?? "Wpis"} />
      {getEnv().convexUrl === undefined ? (
        <p>Ta strona potrzebuje połączenia z serwerem.</p>
      ) : (
        <QueryBoundary resetKey={slug}>
          <EntryView
            slug={slug}
            onTitle={setTitle}
            onLostFocus={focusHeading}
          />
        </QueryBoundary>
      )}
    </section>
  );
}
