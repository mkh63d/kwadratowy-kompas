import type { Infer } from "convex/values";
import type { EntryExtraction } from "../ai/schemas/entryExtraction";
import type { suggestionValidator } from "../ingest/tables";
import {
  type DoubtReason,
  type SuggestedField,
  suggestedFieldValidator,
} from "../lib/enums";
import { ENTRY_LIMITS, EntryFields } from "../moderation/contract";
import {
  type DateReading,
  FIRST_YEAR,
  LAST_YEAR,
  readDates,
} from "./dateReading";

export type Suggestion = Infer<typeof suggestionValidator>;
type Fields = Suggestion["fields"];
type Doubt = Suggestion["doubts"][number];
type ReplyDate = NonNullable<EntryExtraction["startsAt"]>;

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_BACK = 30;
const QUOTE_LIMIT = 200;

const MOST_IMPORTANT_FIRST: DoubtReason[] = [
  "conflict",
  "not_in_source",
  "year_added",
  "shortened",
  "unsure",
];

const RENAMED_FIELDS = new Map<string, SuggestedField>([
  ["startsAt", "start"],
  ["endsAt", "end"],
]);

const RANGE_SIGN = /^ ?(?:[-‐‑‒–—−]|do) ?$/;

const isWellFormed = (value: string) => !/\p{Surrogate}/u.test(value);

const comparable = (value: string) =>
  value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

function* occurrences(text: string, part: string): Generator<number> {
  if (part === "") return;
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1))
    yield at;
}

function cut(value: string, limit: number): string {
  const kept = value.slice(0, limit);
  return isWellFormed(kept) ? kept : kept.slice(0, -1);
}

function cutAtWord(value: string, limit: number): string {
  let end = limit;
  while (end > 0 && !/\s/.test(value.charAt(end))) end--;
  return end === 0 ? cut(value, limit) : value.slice(0, end).trimEnd();
}

class Source {
  readonly dates: DateReading;
  readonly wholeNumbers = new Set<number>();
  private readonly text: string;
  private readonly insideNumber = new Set<number>();

  constructor(text: string) {
    this.text = comparable(text);
    this.dates = readDates(this.text);
    this.readNumbers();
  }

  // "150 000,00" is one whole number; "50 tys." is not the number 50, nor is "10–15 tys." 10.
  private readNumbers(): void {
    const numbers =
      /(\d{1,3}(?:[ .]\d{3})+(?!\d)|\d+)([.,]\d+)?( ?-? ?(?:tys|tyś|mln|mld|milion|miliard)| ?[km](?!\p{L}))?/gu;
    let next = { start: -1, isMultiplied: false };
    for (const match of [...this.text.matchAll(numbers)].reverse()) {
      const [all, whole = "", fraction = "", multiplier = ""] = match;
      const end = match.index + all.length;
      const value = Number(whole.replace(/[ .]/g, ""));
      const sharesMultiplier =
        next.isMultiplied &&
        value < 1000 &&
        next.start - end <= 4 &&
        RANGE_SIGN.test(this.text.slice(end, next.start));
      const isMultiplied = multiplier !== "" || sharesMultiplier;
      for (let at = match.index + 1; at < end; at++) this.insideNumber.add(at);
      if (sharesMultiplier) this.insideNumber.add(end);
      if (!isMultiplied && /^(?:[.,]0{1,2})?$/.test(fraction))
        this.wholeNumbers.add(value);
      next = { start: match.index, isMultiplied };
    }
  }

  // "500 zł" is not in "1 500 zł", and "50" is not in "50 tys.".
  includes(value: string): boolean {
    const part = comparable(value);
    for (const at of occurrences(this.text, part)) {
      const splitsNumber =
        this.insideNumber.has(at) || this.insideNumber.has(at + part.length);
      if (!splitsNumber) return true;
    }
    return false;
  }

  positionsOf(quote: string): Generator<number> {
    return occurrences(this.text, comparable(quote));
  }
}

type ReadDate = {
  month: number;
  day: number;
  time: string | null;
  year: number | null;
  confirmed: boolean;
};

const utcDay = (year: number, { month, day }: { month: number; day: number }) =>
  Date.UTC(year, month - 1, day);

function isRealDay(
  year: number,
  { month, day }: { month: number; day: number },
): boolean {
  const date = new Date(utcDay(year, { month, day }));
  return (
    year >= FIRST_YEAR &&
    year <= LAST_YEAR &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function readDate(reply: ReplyDate | null, source: Source): ReadDate | null {
  if (reply === null) return null;
  const { month, day, quote } = reply;

  const inQuote = readDates(comparable(quote));
  const days = [...inQuote.days].filter(
    ([, date]) => date.day === day && date.month === month,
  );
  const time =
    reply.time !== null && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reply.time)
      ? reply.time
      : null;
  const times = [...inQuote.times].filter(([, value]) => value === time);

  // A quote can be cut so that it hides what a number is: "17, 20 stycznia" out of "9–17, 20
  // stycznia". So the same digits must mean the same in the source.
  const { dates } = source;
  const isConfirmedAt = (at: number) =>
    days.some(([start, date]) => {
      const inSource = dates.days.get(at + start);
      return (
        inSource?.month === month &&
        (date.year === null || inSource.year === date.year)
      );
    }) &&
    (reply.time === null ||
      times.some(([start]) => dates.times.get(at + start) === time));

  let confirmed = false;
  if (days.length > 0 && (reply.time === null || times.length > 0)) {
    for (const at of source.positionsOf(quote)) {
      confirmed = isConfirmedAt(at);
      if (confirmed) break;
    }
  }

  const years = new Set(
    days.flatMap(([, date]) => (date.year === null ? [] : [date.year])),
  );
  const [year = null] = years.size === 1 ? years : [];
  if (year !== null && !isRealDay(year, { month, day })) return null;
  return { month, day, time, year, confirmed };
}

function nearestYear(date: ReadDate, referenceAt: number): number | null {
  const earliest =
    Math.floor(referenceAt / DAY_MS) * DAY_MS - DAYS_BACK * DAY_MS;
  const current = new Date(referenceAt).getUTCFullYear();
  return (
    [current - 1, current, current + 1].find(
      (year) => isRealDay(year, date) && utcDay(year, date) >= earliest,
    ) ?? null
  );
}

function yearBeside(
  date: ReadDate,
  other: ReadDate,
  otherYear: number,
  side: "before" | "after",
): number | null {
  const limit = utcDay(otherYear, other);
  const years =
    side === "before" ? [otherYear, otherYear - 1] : [otherYear, otherYear + 1];
  const fits = (year: number) =>
    side === "before"
      ? utcDay(year, date) <= limit
      : utcDay(year, date) >= limit;
  return years.find((year) => isRealDay(year, date) && fits(year)) ?? null;
}

function rangeYears(
  start: ReadDate | null,
  end: ReadDate | null,
  referenceAt: number,
): { startYear: number | null; endYear: number | null } {
  let startYear = start?.year ?? null;
  let endYear = end?.year ?? null;
  if (end && endYear === null) {
    endYear =
      start && startYear !== null
        ? yearBeside(end, start, startYear, "after")
        : nearestYear(end, referenceAt);
  }
  if (start && startYear === null) {
    startYear =
      end && endYear !== null
        ? yearBeside(start, end, endYear, "before")
        : nearestYear(start, referenceAt);
  }
  return { startYear, endYear };
}

const HOST_AND_REST = /^(https?:\/\/)?([^/?#]*)([^]*)$/i;
const DOMAIN = /\.[\p{L}-][\p{L}\d-]+$/u;

function linkParts(link: string) {
  const [, scheme = "", host = "", rest = ""] = HOST_AND_REST.exec(link) ?? [];
  const path = rest.endsWith("/") ? rest.slice(0, -1) : rest;
  return {
    scheme: scheme.toLowerCase(),
    address: host.toLowerCase() + path,
    host,
  };
}

function withoutTrailingPunctuation(link: string): string {
  let end = link.length;
  while (end > 0 && ".,;:!?".includes(link.charAt(end - 1))) end--;
  return link.slice(0, end);
}

function findLink(
  reply: string,
  text: string,
): { url: string; schemeAdded: boolean } | null {
  const wanted = linkParts(reply.trim());
  const matches = text
    .split(/[\s"'`„“”‟«»‹›‘’‚()[\]{}<>]/)
    .map(withoutTrailingPunctuation)
    .filter((link) => linkParts(link).address === wanted.address);

  const isAllowed = (url: string) =>
    EntryFields.shape.url.safeParse(url).success;
  const whole = matches.find(
    (link) => linkParts(link).scheme === wanted.scheme && isAllowed(link),
  );
  if (whole !== undefined) return { url: whole, schemeAdded: false };

  if (wanted.scheme === "http://" || !DOMAIN.test(wanted.host)) return null;
  const bare = matches.find(
    (link) => linkParts(link).scheme === "" && isAllowed(`https://${link}`),
  );
  return bare === undefined
    ? null
    : { url: `https://${bare}`, schemeAdded: true };
}

class SuggestionBuilder {
  readonly fields: Fields = {};
  private readonly doubts = new Map<SuggestedField, Doubt>();
  private readonly quotes: Partial<Record<SuggestedField, string>>;

  constructor(quotes: Partial<Record<SuggestedField, string>>) {
    this.quotes = quotes;
  }

  doubt(field: SuggestedField, reason: DoubtReason): void {
    const current = this.doubts.get(field);
    const rank = (value: DoubtReason) => MOST_IMPORTANT_FIRST.indexOf(value);
    if (current && rank(current.reason) <= rank(reason)) return;
    const kept = cut(this.quotes[field]?.trim() ?? "", QUOTE_LIMIT);
    // Convex refuses a string with a lone surrogate.
    const hasQuote = kept !== "" && isWellFormed(kept);
    this.doubts.set(field, { field, reason, ...(hasQuote && { quote: kept }) });
  }

  text(
    field: "title" | "summary" | "organizer" | "location" | "amountText",
    reply: string | null,
  ): void {
    const value = reply?.trim() ?? "";
    if (value === "" || !isWellFormed(value)) return;
    const limit = ENTRY_LIMITS[field];
    if (value.length > limit) this.doubt(field, "shortened");
    this.fields[field] = value.length > limit ? cutAtWord(value, limit) : value;
  }

  date(
    field: "start" | "end" | "deadline",
    date: ReadDate | null,
    year: number | null,
  ): void {
    if (date === null || year === null) return;
    this.fields[field] = {
      date: new Date(utcDay(year, date)).toISOString().slice(0, 10),
      ...(date.time !== null && { time: date.time }),
    };
    if (!date.confirmed) this.doubt(field, "not_in_source");
    else if (date.year === null) this.doubt(field, "year_added");
  }

  build(): Suggestion {
    const doubts = suggestedFieldValidator.members.flatMap(
      ({ value }) => this.doubts.get(value) ?? [],
    );
    return { fields: this.fields, doubts };
  }
}

function endsBeforeStart({ start, end }: Fields): boolean {
  if (!start || !end) return false;
  if (start.date !== end.date) return end.date < start.date;
  return (
    start.time !== undefined && end.time !== undefined && end.time < start.time
  );
}

function cleanTags(tags: string[]): string[] {
  const cleaned = tags
    .flatMap((tag) => tag.split(","))
    .map((tag) => tag.trim().toLocaleLowerCase("pl"))
    .filter(
      (tag) =>
        tag !== "" && tag.length <= ENTRY_LIMITS.tag && isWellFormed(tag),
    );
  return [...new Set(cleaned)].slice(0, ENTRY_LIMITS.tags);
}

/** Takes the raw reply: a field with a lone surrogate must be seen here to become a gap. */
export function toSuggestion(
  reply: EntryExtraction,
  { text, referenceAt }: { text: string; referenceAt: number },
): Suggestion {
  const source = new Source(text);
  const result = new SuggestionBuilder({
    start: reply.startsAt?.quote,
    end: reply.endsAt?.quote,
    deadline: reply.deadline?.quote,
  });
  const { fields } = result;

  if (reply.type !== null) fields.type = reply.type;
  if (reply.cost !== null) fields.cost = reply.cost;
  if (reply.isOnline) fields.isOnline = true;

  for (const field of ["title", "summary", "organizer", "location"] as const)
    result.text(field, reply[field]);
  result.text("amountText", reply.amountText);
  if (fields.amountText !== undefined && !source.includes(reply.amountText!))
    result.doubt("amountText", "not_in_source");

  const link = reply.url === null ? null : findLink(reply.url, text);
  if (link) {
    fields.url = link.url;
    if (link.schemeAdded) result.doubt("url", "not_in_source");
  }

  const amount = reply.amountMaxPln;
  if (amount !== null && Number.isSafeInteger(amount) && amount >= 0) {
    fields.amountMaxPln = amount;
    if (!source.wholeNumbers.has(amount))
      result.doubt("amountMaxPln", "not_in_source");
  }

  const tags = cleanTags(reply.tags);
  if (tags.length > 0) fields.tags = tags;
  if (reply.stages.length > 0) fields.stages = [...new Set(reply.stages)];

  const start = readDate(reply.startsAt, source);
  const end = readDate(reply.endsAt, source);
  const deadline = readDate(reply.deadline, source);
  const { startYear, endYear } = rangeYears(start, end, referenceAt);
  result.date("start", start, startYear);
  result.date("end", end, endYear);
  result.date(
    "deadline",
    deadline,
    deadline && (deadline.year ?? nearestYear(deadline, referenceAt)),
  );
  if (endsBeforeStart(fields)) {
    result.doubt("start", "conflict");
    result.doubt("end", "conflict");
  }

  for (const name of reply.unsure) {
    const field = RENAMED_FIELDS.get(name) ?? (name as SuggestedField);
    if (Object.hasOwn(reply, name) && Object.hasOwn(fields, field))
      result.doubt(field, "unsure");
  }
  return result.build();
}
