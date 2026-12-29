import { Link } from "react-router";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { Card } from "../../components/ui/Card";
import { amountOf, labelsOf } from "./cardData";
import { FullDate, Labels } from "./EntryParts";
import { TYPE_LABELS } from "./labels";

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
  return (
    <Card className="space-y-2 wrap-break-word">
      <p className="text-muted text-sm">{TYPE_LABELS[entry.type]}</p>
      <Title className="text-xl font-bold">
        <Link to={`/w/${entry.slug}`} className="link-block">
          {entry.title}
        </Link>
      </Title>
      <p>{entry.summary}</p>
      {entry.organizer && (
        <p className="text-muted text-sm">{entry.organizer}</p>
      )}
      <p className="text-sm font-medium">
        <FullDate entry={entry} />
      </p>
      {amount && <p className="text-sm">{amount}</p>}
      <Labels labels={labelsOf(entry, now)} />
    </Card>
  );
}
