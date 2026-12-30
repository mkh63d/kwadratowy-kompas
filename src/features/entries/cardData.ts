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

type DatedEntry = Pick<
  PublicEntry,
  "type" | "startsAt" | "endsAt" | "deadline"
>;

const NO_TERM = "Bez terminu";

function machineDate(timestamp: number, boundary: DateBoundary): string {
  const { date, time } = toWarsawInput(timestamp, boundary);
  // Without a known time the instant would name the previous day in UTC.
  return time === "" ? date : new Date(timestamp).toISOString();
}

type Term = { from: number; to?: number } | { until: number } | null;

function termOf(entry: DatedEntry): Term {
  const event = isEventType(entry.type);
  if (event && entry.startsAt !== undefined) {
    return { from: entry.startsAt, to: entry.endsAt };
  }
  const until = event
    ? (entry.endsAt ?? entry.deadline)
    : (entry.deadline ?? entry.endsAt);
  return until === undefined ? null : { until };
}

export function mainDate(entry: DatedEntry): EntryDate {
  const term = termOf(entry);
  if (!term) return { text: NO_TERM };
  if ("from" in term) {
    return {
      text: formatDateRange(term.from, term.to),
      dateTime: machineDate(term.from, "start"),
    };
  }
  return {
    text: `Do ${formatDateTime(term.until, "end")}`,
    dateTime: machineDate(term.until, "end"),
  };
}

// The formatters take a Warsaw calendar day written as midnight UTC, so the zone
// of the machine never takes part.
function calendarDay(timestamp: number, boundary: DateBoundary): number {
  return Date.parse(toWarsawInput(timestamp, boundary).date);
}

const shortMonth = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});
const longMonth = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
});

const FAR_DAYS = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

function isFar(day: number, now: number): boolean {
  return Math.abs(day - calendarDay(now, "start")) >= FAR_DAYS * DAY_MS;
}

function shortRange(from: number, to: number, now: number): string {
  const far = isFar(from, now) || isFar(to, now);
  const year = (day: number) =>
    far ? ` ${new Date(day).getUTCFullYear()}` : "";
  const last = shortMonth.format(to) + year(to);
  if (from === to) return last;

  const [first, second] = [new Date(from), new Date(to)];
  if (first.getUTCFullYear() !== second.getUTCFullYear()) {
    return `${shortMonth.format(from)}${year(from)} – ${last}`;
  }
  return first.getUTCMonth() === second.getUTCMonth()
    ? `${first.getUTCDate()}–${last}`
    : `${shortMonth.format(from)} – ${last}`;
}

/** The main date as the big text shows it: no time, and the year only when far off. */
export function shortDate(entry: DatedEntry, now: number): EntryDate {
  const term = termOf(entry);
  if (!term) return { text: NO_TERM };
  if ("from" in term) {
    const from = calendarDay(term.from, "start");
    const to = term.to === undefined ? from : calendarDay(term.to, "end");
    return {
      text: shortRange(from, to, now),
      dateTime: machineDate(term.from, "start"),
    };
  }
  const day = calendarDay(term.until, "end");
  const year = isFar(day, now) ? ` ${new Date(day).getUTCFullYear()}` : "";
  return {
    text: `Do ${longMonth.format(day)}${year}`,
    dateTime: machineDate(term.until, "end"),
  };
}

export type Headline = {
  big: EntryDate;
  /** The one of date and amount that is not the big text. */
  other?: EntryDate;
};

function publicationDate(publishedAt: number, now: number): EntryDate {
  const day = calendarDay(publishedAt, "start");
  return {
    text: shortRange(day, day, now),
    dateTime: new Date(publishedAt).toISOString(),
  };
}

/** Which text of an entry is the big one, and which goes below it. */
export function headlineOf(entry: PublicEntry, now: number): Headline {
  const amount = amountOf(entry)?.trim() || undefined;
  const other = amount ? { text: amount } : undefined;
  if (entry.type === "news") {
    return { big: publicationDate(entry.publishedAt, now), other };
  }
  if (isEventType(entry.type) || !amount) {
    const big = shortDate(entry, now);
    return { big, other };
  }
  const date = mainDate(entry);
  return { big: { text: amount }, other: date };
}

export type DateBadge = {
  caption: "Od" | "Do" | "Od–do" | "Z dnia";
  /** Two for a range across months. */
  parts: { day: string; month: string }[];
};

/** The date as the list draws it. News show their publication day. */
export function dateBadge(entry: PublicEntry, now: number): DateBadge | null {
  const badge = (caption: DateBadge["caption"], from: number, to = from) => ({
    caption,
    parts: shortRange(from, to, now)
      .split(" – ")
      .map((part) => {
        const [day = "", ...month] = part.split(" ");
        return { day, month: month.join(" ") };
      }),
  });
  if (entry.type === "news") {
    return badge("Z dnia", calendarDay(entry.publishedAt, "start"));
  }
  const term = termOf(entry);
  if (!term) return null;
  if ("until" in term) return badge("Do", calendarDay(term.until, "end"));
  const from = calendarDay(term.from, "start");
  const to = term.to === undefined ? from : calendarDay(term.to, "end");
  return badge(from === to ? "Od" : "Od–do", from, to);
}

export function placeOf(entry: PublicEntry): string | undefined {
  if (entry.location && entry.isOnline) {
    return `${entry.location} (także online)`;
  }
  return entry.location || (entry.isOnline ? "Online" : undefined);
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

export type Fact = EntryDate & { label: string };

/** The labelled rows of the entry page. */
export function factsOf(entry: PublicEntry): Fact[] {
  const amount = amountOf(entry)?.trim();
  const place = placeOf(entry);
  const news = entry.type === "news";
  const dates = datesOf(entry);
  return [
    ...(amount ? [{ label: "Kwota", text: amount }] : []),
    ...(place ? [{ label: "Miejsce", text: place }] : []),
    // News has no closing date to miss, and its publication day is the big text.
    ...(!news && !mainDate(entry).dateTime
      ? [{ label: "Termin", text: mainDate(entry).text }]
      : []),
    ...(news ? dates.filter((row) => row.label !== "Opublikowano") : dates),
  ];
}
