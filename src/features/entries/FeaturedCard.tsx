import { Link } from "react-router";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { BigText } from "./BigTextView";
import { headlineOf, labelsOf } from "./cardData";
import { TYPE_COLOURS, TYPE_LABELS } from "./labels";

/** A list item of the featured grid. `wide` takes the whole row on a phone. */
export function FeaturedCard({
  entry,
  now,
  wide,
}: {
  entry: PublicEntry;
  now: number;
  wide: boolean;
}) {
  const colour = TYPE_COLOURS[entry.type];
  const { big, other } = headlineOf(entry, now);
  const labels = labelsOf(entry, now);
  return (
    <li
      className={`rounded-card bg-card hover:bg-card-hover desk:min-h-63 md:p-card relative flex flex-col justify-between gap-4 wrap-break-word forced-colors:border ${
        wide ? "p-card col-span-full md:col-auto" : "px-3.5 py-4"
      }`}
    >
      <div
        className={`flex gap-x-3 gap-y-1 font-bold ${
          wide
            ? "flex-wrap justify-between"
            : "flex-col text-sm md:flex-row md:flex-wrap md:justify-between md:text-base"
        }`}
      >
        <p className={colour}>{TYPE_LABELS[entry.type]}</p>
        {labels.length > 0 && (
          <ul aria-label="Oznaczenia" className="flex flex-col gap-1">
            {labels.map((label) => (
              <li key={label} className="flex gap-2">
                <span
                  aria-hidden="true"
                  className={`mt-[0.2em] h-[1.05em] w-[0.6em] shrink-0 bg-current [clip-path:polygon(50%_0,100%_0,50%_100%,0_100%)] forced-colors:hidden ${colour}`}
                />
                {label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <BigText
          text={big.text}
          dateTime={big.dateTime}
          className={`${colour} desk:[--big-max:4rem] md:[--big-max:2.5rem] ${
            wide ? "[--big-max:5rem]" : "[--big-max:1.625rem]"
          }`}
        />
        <h3
          className={`desk:text-2xl mt-3 font-extrabold text-balance md:text-[1.375rem] ${
            wide
              ? "text-[length:min(1.75rem,10vw)] leading-[1.08]"
              : "text-lg leading-[1.12]"
          }`}
        >
          {/* The whole card is the target of the title link. */}
          <Link
            to={`/w/${entry.slug}`}
            className="after:rounded-card rounded after:absolute after:inset-0"
          >
            {entry.title}
          </Link>
        </h3>
        <p className="mt-2">{entry.summary}</p>
        {(entry.organizer || other) && (
          <div className="text-muted mt-2 text-sm md:text-base">
            {entry.organizer && <p>{entry.organizer}</p>}
            {other && (
              <p>
                {other.dateTime ? (
                  <time dateTime={other.dateTime}>{other.text}</time>
                ) : (
                  other.text
                )}
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
