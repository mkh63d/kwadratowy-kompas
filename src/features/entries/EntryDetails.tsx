import { useId } from "react";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { buttonClass } from "../../components/ui/buttonClass";
import { BigText } from "./BigTextView";
import { factsOf, headlineOf, labelsOf } from "./cardData";
import { Labels } from "./EntryParts";
import { ExternalLink } from "./ExternalLink";
import { httpsUrl } from "./httpsUrl";
import { TYPE_COLOURS, TYPE_LABELS } from "./labels";

const CARD = "rounded-card bg-card p-card min-w-0 forced-colors:border";

/** What stands above the title in the header card. */
export function EntryKind({ entry, now }: { entry: PublicEntry; now: number }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
      <p className={TYPE_COLOURS[entry.type]}>{TYPE_LABELS[entry.type]}</p>
      <Labels labels={labelsOf(entry, now)} />
    </div>
  );
}

export function EntryBigText({
  entry,
  now,
}: {
  entry: PublicEntry;
  now: number;
}) {
  const { big } = headlineOf(entry, now);
  return (
    <BigText
      text={big.text}
      dateTime={big.dateTime}
      className={`${TYPE_COLOURS[entry.type]} desk:[--big-max:10.5rem] mt-6 mb-3 [--big-max:5rem] md:[--big-max:9rem]`}
    />
  );
}

export function EntrySummary({ entry }: { entry: PublicEntry }) {
  return (
    <>
      <p className="mt-3 text-lg">{entry.summary}</p>
      {entry.organizer && <p className="text-muted mt-2">{entry.organizer}</p>}
    </>
  );
}

export function EntryFacts({ entry }: { entry: PublicEntry }) {
  const facts = factsOf(entry);
  const organizerUrl = httpsUrl(entry.url);
  const hostId = useId();
  if (facts.length === 0 && !organizerUrl) return null;
  return (
    // Scrolls on its own when it is taller than the window it sticks in.
    <div
      className={`${CARD} desk:sticky desk:top-5 desk:col-start-2 desk:row-span-2 desk:row-start-1 desk:max-h-[calc(100dvh-2.5rem)] desk:overflow-y-auto`}
    >
      {facts.length > 0 && (
        <dl>
          {facts.map(({ label, text, dateTime }) => (
            <div
              key={label}
              className="border-line flex flex-wrap justify-between gap-x-4 border-t py-2.5 first:border-t-0 first:pt-0 last:pb-0"
            >
              <dt className="text-muted">{label}</dt>
              <dd className="ml-auto min-w-0 text-right font-bold">
                {dateTime ? <time dateTime={dateTime}>{text}</time> : text}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {organizerUrl && (
        <div className={`text-center ${facts.length > 0 ? "mt-4" : ""}`}>
          <p>
            <ExternalLink
              url={organizerUrl}
              describedBy={hostId}
              className={`${buttonClass(entry.archived ? "secondary" : "primary")} w-full`}
            >
              Przejdź do strony organizatora
            </ExternalLink>
          </p>
          <p id={hostId} className="text-muted mt-2 text-sm">
            Link prowadzi poza serwis: {organizerUrl.hostname}
          </p>
        </div>
      )}
    </div>
  );
}

export function EntryBody({ entry }: { entry: PublicEntry }) {
  const headingId = useId();
  const sources = entry.attributions.length > 0;
  if (!entry.body && !sources) return null;
  return (
    <section
      aria-labelledby={entry.body ? headingId : undefined}
      className={`${CARD} desk:col-start-1 space-y-4`}
    >
      {entry.body && (
        <>
          <h2 id={headingId} className="text-heading font-extrabold">
            Szczegóły
          </h2>
          <p className="max-w-[52ch] text-[1.0625rem] leading-[1.55] whitespace-pre-wrap">
            {entry.body}
          </p>
        </>
      )}
      {sources && (
        <div
          className={`text-muted max-w-[52ch] space-y-1 ${entry.body ? "border-line border-t pt-4" : ""}`}
        >
          {entry.attributions.map(({ name, url }, index) => {
            const sourceUrl = httpsUrl(url);
            // Two sources may share a name; their lines must not repeat.
            const firstOfName =
              entry.attributions.findIndex((other) => other.name === name) ===
              index;
            const promos = firstOfName
              ? entry.promos.filter((promo) => promo.sourceName === name)
              : [];
            return (
              <div key={index} className="space-y-1">
                <p>
                  Źródło:{" "}
                  {sourceUrl ? (
                    <ExternalLink url={sourceUrl} className="link">
                      {name}
                    </ExternalLink>
                  ) : (
                    name
                  )}
                </p>
                {promos.map(({ line }, promoIndex) => (
                  <p key={promoIndex}>{line}</p>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
