import { Link } from "react-router";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { Card } from "../../components/ui/Card";
import { formatDate } from "../../lib/dates";
import { amountOf, labelsOf, mainDate } from "./cardData";
import { TYPE_LABELS } from "./labels";

// News have no term to show; they are ordered by publication.
function CardDate({ entry }: { entry: PublicEntry }) {
  if (entry.type === "news") {
    return (
      <>
        Opublikowano{" "}
        <time dateTime={new Date(entry.publishedAt).toISOString()}>
          {formatDate(entry.publishedAt)}
        </time>
      </>
    );
  }
  const date = mainDate(entry);
  return date.dateTime ? (
    <time dateTime={date.dateTime}>{date.text}</time>
  ) : (
    date.text
  );
}

export function EntryCard({
  entry,
  now,
  headingLevel = 2,
}: {
  entry: PublicEntry;
  now: number;
  headingLevel?: 2 | 3;
}) {
  const Title = `h${headingLevel}` as const;
  const amount = amountOf(entry);
  const labels = labelsOf(entry, now);
  return (
    <Card className="space-y-2 wrap-break-word">
      <p className="text-sm text-slate-600">{TYPE_LABELS[entry.type]}</p>
      <Title className="text-xl font-bold">
        <Link
          to={`/w/${entry.slug}`}
          className="rounded text-indigo-600 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          {entry.title}
        </Link>
      </Title>
      <p>{entry.summary}</p>
      {entry.organizer && (
        <p className="text-sm text-slate-600">{entry.organizer}</p>
      )}
      <p className="text-sm font-medium">
        <CardDate entry={entry} />
      </p>
      {amount && <p className="text-sm">{amount}</p>}
      {labels.length > 0 && (
        <ul aria-label="Oznaczenia" className="flex flex-wrap gap-2 text-sm">
          {labels.map((label) => (
            <li key={label} className="rounded-md bg-slate-100 px-2">
              {label}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
