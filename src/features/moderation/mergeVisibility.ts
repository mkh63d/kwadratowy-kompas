import { hasEnded } from "../../../convex/lib/entryDates";
import type { StoredEntry } from "./editEntryModel";

export type Shown = Pick<StoredEntry, "status" | "type" | "sponsored"> &
  Partial<Pick<StoredEntry, "startsAt" | "endsAt" | "deadline">>;

export type Hidden = "pending" | "archived" | "gone" | "sponsored" | "ended";

export const HIDDEN_REASONS: Record<Hidden, string> = {
  pending: "jest szkicem",
  archived: "jest w archiwum",
  gone: "został odrzucony albo wycofany",
  sponsored: "jest sponsorowany, a takie wpisy są teraz ukryte",
  ended: "ma już minione daty",
};

/** Mirrors `convex/lib/visibility.ts`, which the frontend cannot import; a test compares them. */
export function presenceOf(entry: Shown, sponsoring: boolean, now: number) {
  const visible = !entry.sponsored || sponsoring;
  const published = entry.status === "published";
  return {
    listed: visible && published && !hasEnded(entry, now),
    page: visible && (published || entry.status === "archived"),
  };
}

function hiddenOf(
  entry: Shown,
  sponsoring: boolean,
  now: number,
): Hidden | undefined {
  if (entry.status === "rejected" || entry.status === "withdrawn") {
    return "gone";
  }
  if (entry.sponsored && !sponsoring) return "sponsored";
  if (entry.status !== "published") return entry.status;
  return hasEnded(entry, now) ? "ended" : undefined;
}

/** Why a merge leaves the public with less than the duplicate gave them. */
export function lostByMerge(
  duplicate: Shown,
  target: Shown,
  sponsoring: boolean,
  now: number,
): Hidden | undefined {
  const before = presenceOf(duplicate, sponsoring, now);
  const after = presenceOf(target, sponsoring, now);
  const loses =
    (before.listed && !after.listed) || (before.page && !after.page);
  return loses ? hiddenOf(target, sponsoring, now) : undefined;
}
