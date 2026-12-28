const TIME_ZONE = "Europe/Warsaw";
const HOUR_MS = 60 * 60 * 1000;

// Warsaw is only ever UTC+1 or UTC+2 in these years.
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

/** `start` is a start; `end` is an end or a deadline. */
export type DateBoundary = "start" | "end";

// A timestamp has no "time unknown" flag, so these times stand for it and are never shown.
const UNKNOWN_TIME: Record<DateBoundary, string> = {
  start: "00:00",
  end: "23:59",
};

/** Values of native `date` and `time` inputs; an empty `time` means unknown. */
export type DateTimeInput = { date: string; time: string };

/** `nonexistent` is the hour the clocks skip in spring. */
export type ParsedDateTime =
  | { ok: true; timestamp: number }
  | { ok: false; reason: "invalid" | "nonexistent" };

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dateFormat = new Intl.DateTimeFormat("pl-PL", {
  timeZone: TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  dateStyle: "long",
});

function wallClock(timestamp: number): DateTimeInput {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const { type, value } of partsFormat.formatToParts(timestamp)) {
    parts[type] = value;
  }
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

export function fromWarsawInput(
  { date, time }: DateTimeInput,
  boundary: DateBoundary,
): ParsedDateTime {
  const wallTime = time || UNKNOWN_TIME[boundary];
  const typed = `${date}T${wallTime}`;
  const asUtc = Date.parse(`${typed}Z`);
  const year = Number(date.slice(0, 4));
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(typed) ||
    Number.isNaN(asUtc) ||
    // Date.parse rolls 30 February over to March instead of refusing it.
    new Date(asUtc).toISOString().slice(0, 16) !== typed ||
    year < MIN_YEAR ||
    year > MAX_YEAR
  ) {
    return { ok: false, reason: "invalid" };
  }

  // UTC+2 goes first: in the repeated autumn hour it is the earlier instant.
  const timestamp = [asUtc - 2 * HOUR_MS, asUtc - HOUR_MS].find((candidate) => {
    const shown = wallClock(candidate);
    return shown.date === date && shown.time === wallTime;
  });
  return timestamp === undefined
    ? { ok: false, reason: "nonexistent" }
    : { ok: true, timestamp };
}

export function toWarsawInput(
  timestamp: number,
  boundary: DateBoundary,
): DateTimeInput {
  const { date, time } = wallClock(timestamp);
  return { date, time: time === UNKNOWN_TIME[boundary] ? "" : time };
}

/** The end of the day for an event whose start has no time. */
export function impliedEventEnd(startsAt: number): number | undefined {
  const { date, time } = toWarsawInput(startsAt, "start");
  if (time !== "") return undefined;
  const end = fromWarsawInput({ date, time: "" }, "end");
  return end.ok ? end.timestamp : undefined;
}

export function formatDate(timestamp: number): string {
  return dateFormat.format(timestamp);
}

/** Without a `boundary` the time is always shown, as for a moment something happened. */
export function formatDateTime(
  timestamp: number,
  boundary?: DateBoundary,
): string {
  const { time } = wallClock(timestamp);
  return boundary !== undefined && time === UNKNOWN_TIME[boundary]
    ? formatDate(timestamp)
    : `${formatDate(timestamp)}, ${time}`;
}

export function formatDateRange(startsAt: number, endsAt?: number): string {
  const start = formatDateTime(startsAt, "start");
  if (endsAt === undefined) return start;

  const from = toWarsawInput(startsAt, "start");
  const to = toWarsawInput(endsAt, "end");
  if (from.date === to.date) {
    if (to.time === "") return start;
    return from.time === "" ? `${start}, do ${to.time}` : `${start}–${to.time}`;
  }
  return `${start} – ${formatDateTime(endsAt, "end")}`;
}
