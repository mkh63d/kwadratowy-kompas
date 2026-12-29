import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { formatDate } from "../../lib/dates";
import { mainDate } from "./cardData";

// News have no term to show; they are ordered by publication.
export function FullDate({ entry }: { entry: PublicEntry }) {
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

export function Labels({
  labels,
  className = "",
}: {
  labels: string[];
  className?: string;
}) {
  if (labels.length === 0) return null;
  return (
    <ul
      aria-label="Oznaczenia"
      className={`flex flex-wrap gap-2 text-sm ${className}`}
    >
      {labels.map((label) => (
        <li
          key={label}
          className="border-control rounded-xl border px-2 font-bold"
        >
          {label}
        </li>
      ))}
    </ul>
  );
}
