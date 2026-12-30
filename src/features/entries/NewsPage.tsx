import { Card } from "../../components/ui/Card";
import { PageHeading } from "../../components/ui/PageHeading";
import { getEnv } from "../../lib/env";
import { EntryList, type ListCopy } from "./EntryList";
import { NewsCards } from "./NewsCards";
import { QueryBoundary } from "./QueryBoundary";

const COPY: ListCopy = {
  label: "Newsy",
  empty: "Nie ma jeszcze newsów.",
  added: (count) => `Wczytano kolejne newsy: ${count}.`,
  noMore: "Nie ma więcej newsów.",
};

export function NewsPage() {
  return (
    <section className="space-y-4">
      <PageHeading title="Newsy" />
      {getEnv().convexUrl === undefined ? (
        <Card>
          <p>Ta strona potrzebuje połączenia z serwerem.</p>
        </Card>
      ) : (
        <QueryBoundary resetKey="news">
          <EntryList type="news" copy={COPY} list={NewsCards} />
        </QueryBoundary>
      )}
    </section>
  );
}
