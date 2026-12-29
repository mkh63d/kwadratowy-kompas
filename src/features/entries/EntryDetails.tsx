import { useId } from "react";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { amountOf, datesOf, labelsOf, mainDate } from "./cardData";
import { ExternalLink } from "./ExternalLink";
import { httpsUrl } from "./httpsUrl";
import { TYPE_LABELS } from "./labels";

/** Everything about one entry except its title, which is the page heading. */
export function EntryDetails({
  entry,
  now,
}: {
  entry: PublicEntry;
  now: number;
}) {
  const date = mainDate(entry);
  const amount = amountOf(entry);
  const labels = labelsOf(entry, now);
  const organizerUrl = httpsUrl(entry.url);
  const hostId = useId();
  // News has no closing date to miss.
  const undatedNews = entry.type === "news" && !date.dateTime;
  const place =
    entry.location && entry.isOnline
      ? `${entry.location} (także online)`
      : entry.location || (entry.isOnline ? "Online" : undefined);
  return (
    <article className="space-y-4 wrap-break-word">
      <p className="text-muted text-sm">{TYPE_LABELS[entry.type]}</p>
      {labels.length > 0 && (
        <ul aria-label="Oznaczenia" className="flex flex-wrap gap-2 text-sm">
          {labels.map((label) => (
            <li
              key={label}
              className="border-control rounded-xl border px-2 font-bold"
            >
              {label}
            </li>
          ))}
        </ul>
      )}
      <p className="text-lg">{entry.summary}</p>
      {entry.organizer && (
        <p className="text-muted text-sm">{entry.organizer}</p>
      )}
      {!undatedNews && (
        <p className="font-medium">
          {date.dateTime ? (
            <time dateTime={date.dateTime}>{date.text}</time>
          ) : (
            date.text
          )}
        </p>
      )}
      {amount && <p>{amount}</p>}
      {entry.body && <p className="whitespace-pre-wrap">{entry.body}</p>}
      <dl className="space-y-2 text-sm">
        {place && (
          <div>
            <dt className="font-medium">Miejsce</dt>
            <dd>{place}</dd>
          </div>
        )}
        {datesOf(entry).map((row) => (
          <div key={row.label}>
            <dt className="font-medium">{row.label}</dt>
            <dd>
              <time dateTime={row.dateTime}>{row.text}</time>
            </dd>
          </div>
        ))}
      </dl>
      {organizerUrl && (
        <div>
          <p>
            <ExternalLink
              url={organizerUrl}
              describedBy={hostId}
              className="link-block max-w-full"
            >
              Przejdź do strony organizatora
            </ExternalLink>
          </p>
          <p id={hostId} className="text-muted text-sm">
            Link prowadzi poza serwis: {organizerUrl.hostname}
          </p>
        </div>
      )}
      {entry.attributions.length > 0 && (
        <div className="border-line text-muted space-y-1 border-t pt-4 text-sm">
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
    </article>
  );
}
