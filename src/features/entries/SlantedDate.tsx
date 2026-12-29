import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { dateBadge, type DateBadge } from "./cardData";
import { FullDate } from "./EntryParts";

// The slanted shape is a pseudo element reaching past the right edge, which the
// list clips. It turns about its middle, so that in a tall row the edge stays
// clear of the date. The box is painted behind the row's text, which a tall row lets
// the slant reach. On `narrow` the date is a plain line under the text.
const BOX = [
  "text-muted absolute inset-y-0 right-0 -z-10 flex w-[6.625rem] flex-col justify-center pl-[2.125rem] text-[0.9375rem] leading-[1.1]",
  "before:bg-raised before:absolute before:inset-y-0 before:-right-40 before:left-[1.0625rem] before:-z-10 before:origin-left before:-skew-x-(--slant)",
  "md:w-[9.5rem] md:pl-10 md:text-base md:before:left-5",
  "narrow:static narrow:mt-3 narrow:w-auto narrow:pl-0 narrow:before:hidden",
  "forced-colors:before:hidden",
].join(" ");

function Picture({
  caption,
  parts,
}: Pick<DateBadge, "parts"> & { caption?: string }) {
  // A range needs the smaller size to fit beside the text.
  const large = parts.length === 1 && parts.every(({ day }) => day.length <= 2);
  const size = large ? "text-[1.875rem] md:text-[2.125rem]" : "text-[1.375rem]";
  return (
    <span aria-hidden="true" className="block select-none">
      {caption && <span className="block">{caption}</span>}
      {parts.map(({ day, month }, index) => (
        <span key={index} className="text-fg block font-bold">
          <span className={`font-extrabold tracking-[-0.03em] ${size}`}>
            {index > 0 && "– "}
            {day}
          </span>{" "}
          <span>{month}</span>
        </span>
      ))}
    </span>
  );
}

/** The drawn day without its caption, for a card that says the date itself. */
export function SlantedDay({
  entry,
  now,
}: {
  entry: PublicEntry;
  now: number;
}) {
  const badge = dateBadge(entry, now);
  return (
    badge && (
      <div className={BOX}>
        <Picture parts={badge.parts} />
      </div>
    )
  );
}

export function SlantedDate({
  entry,
  now,
}: {
  entry: PublicEntry;
  now: number;
}) {
  const badge = dateBadge(entry, now);
  return (
    <div className={BOX}>
      {badge ? (
        <>
          <Picture {...badge} />
          {/* A copied row takes this one: the drawn date is not selectable. */}
          <span className="sr-only">
            <FullDate entry={entry} />
          </span>
        </>
      ) : (
        <span className="text-fg font-bold">
          <FullDate entry={entry} />
        </span>
      )}
    </div>
  );
}
