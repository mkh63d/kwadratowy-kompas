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
  return (
    <article className="space-y-4 wrap-break-word">
      <p className="text-sm text-slate-600">{TYPE_LABELS[entry.type]}</p>
      {labels.length > 0 && (
        <ul aria-label="Oznaczenia" className="flex flex-wrap gap-2 text-sm">
          {labels.map((label) => (
            <li key={label} className="rounded-md bg-slate-100 px-2">
              {label}
            </li>
          ))}
        </ul>
      )}
      <p className="text-lg">{entry.summary}</p>
      {entry.organizer && (
        <p className="text-sm text-slate-600">{entry.organizer}</p>
      )}
      <p className="font-medium">
        {date.dateTime ? (
          <time dateTime={date.dateTime}>{date.text}</time>
        ) : (
          date.text
        )}
      </p>
      {amount && <p>{amount}</p>}
      {entry.body && <p className="whitespace-pre-wrap">{entry.body}</p>}
      <dl className="space-y-2 text-sm">
        {entry.location && (
          <div>
            <dt className="font-medium">Miejsce</dt>
            <dd>{entry.location}</dd>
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
            <ExternalLink url={organizerUrl} describedBy={hostId}>
              Przejdź do strony organizatora
            </ExternalLink>
          </p>
          <p id={hostId} className="text-sm text-slate-600">
            Link prowadzi poza serwis: {organizerUrl.hostname}
          </p>
        </div>
      )}
      {entry.attributions.length > 0 && (
        <div className="space-y-1 border-t border-slate-200 pt-4 text-sm text-slate-600">
          {entry.attributions.map(({ name, url }, index) => {
            const sourceUrl = httpsUrl(url);
            return (
              <p key={index}>
                Źródło:{" "}
                {sourceUrl ? (
                  <ExternalLink url={sourceUrl}>{name}</ExternalLink>
                ) : (
                  name
                )}
              </p>
            );
          })}
          {entry.promos.map(({ line }, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      )}
    </article>
  );
}
