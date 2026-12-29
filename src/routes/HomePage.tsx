import { PageHeading } from "../components/ui/PageHeading";
import { Opportunities } from "../features/entries/Opportunities";
import { getEnv } from "../lib/env";

export function HomePage() {
  return (
    <section className="space-y-4">
      <PageHeading title="Kwadratowy Kompas" />
      {getEnv().convexUrl === undefined ? (
        <p>Ta strona potrzebuje połączenia z serwerem.</p>
      ) : (
        <Opportunities />
      )}
    </section>
  );
}
