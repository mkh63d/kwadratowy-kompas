import type { Ref } from "react";
import { Link } from "react-router";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { formatDate } from "../../lib/dates";
import { amountOf, labelsOf } from "./cardData";
import { FullDate, Labels } from "./EntryParts";
import { SlantedDay } from "./SlantedDate";

// On a phone a card fills most of the screen and lets the next one show. The first
// is shorter by the height of what stands above it.
const PHONE = "narrow:min-h-0";
const TALL = `min-h-[85svh] md:min-h-0 ${PHONE}`;

// The second of two has nobody to share its row with, or to stack under.
const SECOND = `${TALL} md:nth-2:last:col-span-full desk:nth-2:last:col-span-1 desk:nth-2:last:row-span-2`;

const PLACES = {
  first: `on-paper min-h-[calc(85svh-5rem)] ${PHONE} md:col-span-full md:min-h-110 desk:col-span-2 desk:row-span-2 desk:min-h-150 desk:only:col-span-full`,
  beside: "bg-card hover:bg-card-hover",
  row: `bg-card hover:bg-card-hover ${TALL} md:col-span-full md:min-h-24 md:justify-center md:overflow-hidden md:pr-44`,
};

function NewsCard({
  entry,
  now,
  index,
}: {
  entry: PublicEntry;
  now: number;
  index: number;
}) {
  const place = index === 0 ? "first" : index < 3 ? "beside" : "row";
  const secondary = place === "first" ? "text-ink-muted" : "text-muted";
  const [day, month, year] = formatDate(entry.publishedAt).split(" ");
  const amount = amountOf(entry)?.trim();
  return (
    <li
      className={`rounded-card p-card relative isolate flex flex-col wrap-break-word forced-colors:border ${PLACES[place]} ${
        index === 1 ? SECOND : index === 2 ? TALL : ""
      }`}
    >
      <p
        aria-hidden="true"
        className={`flex flex-wrap items-end gap-x-2.5 text-xl leading-[1.1] font-bold select-none ${
          place === "row" ? "md:hidden" : ""
        }`}
      >
        {/* In forced colours the backplate of a tighter line paints over the card's border. */}
        <span
          className={`text-[length:min(6rem,30vw)] leading-[0.8] font-extrabold tracking-[-0.05em] forced-colors:leading-none ${
            place === "first"
              ? "desk:text-[10.5rem] md:text-[8rem]"
              : "md:text-[3.5rem]"
          }`}
        >
          {day}
        </span>
        <span>
          {month}
          <br />
          {year}
        </span>
      </p>
      {place === "row" && (
        <div className="hidden md:block">
          <SlantedDay entry={entry} now={now} />
        </div>
      )}
      <div
        className={`mt-auto pt-7 ${place === "row" ? "md:mt-0 md:pt-0" : ""}`}
      >
        <h2
          className={`narrow:text-[length:min(1.5rem,10vw)] text-[length:clamp(2rem,9.4vw,2.75rem)] leading-[1.05] font-extrabold tracking-tight ${
            {
              first: "desk:text-[4.25rem] md:text-[3.25rem]",
              beside: "md:text-[1.75rem]",
              row: "md:text-[1.375rem]",
            }[place]
          }`}
        >
          {/* The whole card is the target of the title link. */}
          <Link
            to={`/w/${entry.slug}`}
            className="after:rounded-card rounded after:absolute after:inset-0 after:z-10"
          >
            {entry.title}
          </Link>
        </h2>
        <div className={secondary}>
          <p className="narrow:text-base mt-3 max-w-[60ch] text-lg md:text-base">
            {entry.summary}
          </p>
          {entry.organizer && <p className="mt-3">{entry.organizer}</p>}
          {amount && <p className="mt-1">{amount}</p>}
        </div>
        <Labels labels={labelsOf(entry, now)} className="mt-3" />
      </div>
      <span className="sr-only">
        <FullDate entry={entry} />
      </span>
    </li>
  );
}

/** A grid in date order: one large card, two beside or under it, then rows. */
export function NewsCards({
  ref,
  label,
  entries,
  now,
}: {
  ref: Ref<HTMLUListElement>;
  label: string;
  entries: PublicEntry[];
  now: number;
}) {
  return (
    <ul
      ref={ref}
      aria-label={label}
      className="gap-cards desk:grid-cols-3 grid grid-cols-[minmax(0,1fr)] md:grid-cols-2"
    >
      {entries.map((entry, index) => (
        <NewsCard key={entry.slug} entry={entry} now={now} index={index} />
      ))}
    </ul>
  );
}
