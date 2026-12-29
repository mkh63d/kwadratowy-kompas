import { entryTiming, isEventType } from "../../../convex/lib/entryDates";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import {
  formatDate,
  formatDateRange,
  formatDateTime,
  toWarsawInput,
  type DateBoundary,
} from "../../lib/dates";

const TIMING_LABELS = {
  ended: "Zakończone",
  ongoing: "Trwa",
  signup_closed: "Zapisy zamknięte",
};

const amountFormat = new Intl.NumberFormat("pl-PL", {
  style: "currency",
  currency: "PLN",
  maximumFractionDigits: 0,
});

export type EntryDate = { text: string; dateTime?: string };

function machineDate(timestamp: number, boundary: DateBoundary): string {
  const { date, time } = toWarsawInput(timestamp, boundary);
  // Without a known time the instant would name the previous day in UTC.
  return time === "" ? date : new Date(timestamp).toISOString();
}

export function mainDate(
  entry: Pick<PublicEntry, "type" | "startsAt" | "endsAt" | "deadline">,
): EntryDate {
  const event = isEventType(entry.type);
  if (event && entry.startsAt !== undefined) {
    return {
      text: formatDateRange(entry.startsAt, entry.endsAt),
      dateTime: machineDate(entry.startsAt, "start"),
    };
  }
  const until = event
    ? (entry.endsAt ?? entry.deadline)
    : (entry.deadline ?? entry.endsAt);
  if (until === undefined) return { text: "Bez terminu" };
  return {
    text: `Do ${formatDateTime(until, "end")}`,
    dateTime: machineDate(until, "end"),
  };
}

/** Every date of an entry, for its page. */
export function datesOf(entry: PublicEntry): (EntryDate & { label: string })[] {
  const signup = isEventType(entry.type) ? "Zapisy do" : "Zgłoszenia do";
  const dated = (
    [
      ["Początek", entry.startsAt, "start"],
      ["Koniec", entry.endsAt, "end"],
      [signup, entry.deadline, "end"],
    ] as const
  ).flatMap(([label, timestamp, boundary]) =>
    timestamp === undefined
      ? []
      : [
          {
            label,
            text: formatDateTime(timestamp, boundary),
            dateTime: machineDate(timestamp, boundary),
          },
        ],
  );
  return [
    ...dated,
    {
      label: "Opublikowano",
      text: formatDate(entry.publishedAt),
      dateTime: new Date(entry.publishedAt).toISOString(),
    },
  ];
}

export function amountOf(entry: PublicEntry): string | undefined {
  if (entry.amountText) return entry.amountText;
  return entry.amountMaxPln
    ? `do ${amountFormat.format(entry.amountMaxPln)}`
    : undefined;
}

export function labelsOf(entry: PublicEntry, now: number): string[] {
  // A cancelled event must not read as under way or open for sign-up.
  const cancelled = entry.archived && entry.archiveReason === "cancelled";
  const timing = cancelled ? null : entryTiming(entry, now);
  return [
    timing && TIMING_LABELS[timing],
    entry.featured && "Wyróżnione",
    entry.sponsored && "Sponsorowane",
  ].filter((label): label is string => Boolean(label));
}
