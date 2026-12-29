import { Card } from "../components/ui/Card";
import { PageHeading } from "../components/ui/PageHeading";
import { Opportunities } from "../features/entries/Opportunities";
import { getEnv } from "../lib/env";

// Served by Vercel functions, so these are plain anchors and not router links.
const SUBSCRIPTIONS = [
  { href: "/feed.xml", label: "Kanał RSS" },
  { href: "/events.ics", label: "Kalendarz wydarzeń (iCal)" },
];

export function HomePage() {
  return (
    <section className="space-y-4">
      <PageHeading title="Kwadratowy Kompas" />
      {getEnv().convexUrl === undefined ? (
        <Card>
          <p>Ta strona potrzebuje połączenia z serwerem.</p>
        </Card>
      ) : (
        <>
          <Opportunities />
          <p className="flex flex-wrap gap-4">
            {SUBSCRIPTIONS.map(({ href, label }) => (
              <a key={href} href={href} className="link-block">
                {label}
              </a>
            ))}
          </p>
        </>
      )}
    </section>
  );
}
