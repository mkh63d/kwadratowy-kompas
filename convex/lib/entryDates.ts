// No server imports: the frontend may import this module.
import type { EntryType } from "./enums";

export type EntryDates = {
  type: EntryType;
  startsAt?: number;
  endsAt?: number;
  deadline?: number;
};

export type EntryTiming = "ended" | "ongoing" | "signup_closed" | null;

// Sort keys above any real date: undated entries come after dated ones, and news after both.
export const UNDATED_SORT_BASE = 1e14;
export const NEWS_SORT_BASE = 2e14;

// Keeps a start stored as 00:00 (no time known) from ending that same night.
const DEFAULT_EVENT_DURATION_MS = 6 * 60 * 60 * 1000;

export function isEventType(type: EntryType): boolean {
  return type === "event" || type === "szkolenie" || type === "hackathon";
}

export function activeUntil(entry: EntryDates): number | null {
  if (entry.type === "news") return null;
  if (!isEventType(entry.type)) return entry.deadline ?? entry.endsAt ?? null;
  const defaultEnd =
    entry.startsAt === undefined
      ? undefined
      : entry.startsAt + DEFAULT_EVENT_DURATION_MS;
  return entry.endsAt ?? defaultEnd ?? entry.deadline ?? null;
}

export function hasEnded(entry: EntryDates, now: number): boolean {
  const until = activeUntil(entry);
  return until !== null && until < now;
}

export function entryTiming(entry: EntryDates, now: number): EntryTiming {
  if (hasEnded(entry, now)) return "ended";
  if (!isEventType(entry.type)) return null;
  if (entry.startsAt !== undefined && entry.startsAt <= now) return "ongoing";
  if (entry.deadline !== undefined && entry.deadline < now)
    return "signup_closed";
  return null;
}

// An ordering key, never a date to display.
export function sortAtOf(
  entry: EntryDates & { publishedAt?: number },
  createdAt: number,
): number {
  const listedSince = entry.publishedAt ?? createdAt;
  if (entry.type === "news") return NEWS_SORT_BASE - listedSince;
  const date = isEventType(entry.type)
    ? (entry.startsAt ?? entry.deadline ?? entry.endsAt)
    : (entry.deadline ?? entry.endsAt);
  return date ?? UNDATED_SORT_BASE - listedSince;
}
