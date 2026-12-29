import { Link } from "react-router";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { amountOf, labelsOf, placeOf } from "./cardData";
import { Labels } from "./EntryParts";
import { TYPE_LABELS } from "./labels";
import { SlantedDate } from "./SlantedDate";

/** A list item of the block that `EntryRows` makes. */
export function EntryRow({ entry, now }: { entry: PublicEntry; now: number }) {
  const facts = [
    TYPE_LABELS[entry.type],
    entry.organizer,
    placeOf(entry),
    amountOf(entry),
  ].filter(Boolean);
  return (
    <li className="hover:bg-card-hover narrow:px-card narrow:py-4 md:pl-card relative isolate min-h-24 overflow-hidden py-4 pr-[7.625rem] pl-4 wrap-break-word md:pr-44">
      <h3 className="text-lg leading-[1.15] font-extrabold md:text-xl">
        {/* The whole row is the target of the title link. */}
        <Link
          to={`/w/${entry.slug}`}
          className="rounded after:absolute after:inset-0 after:z-10"
        >
          {entry.title}
        </Link>
      </h3>
      <p className="mt-1">{entry.summary}</p>
      <p className="text-muted mt-1">{facts.join(", ")}</p>
      <Labels labels={labelsOf(entry, now)} className="mt-2" />
      <SlantedDate entry={entry} now={now} />
    </li>
  );
}
