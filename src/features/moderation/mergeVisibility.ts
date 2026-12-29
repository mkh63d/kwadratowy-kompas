import { hasEnded } from "../../../convex/lib/entryDates";
import type { StoredEntry } from "./editEntryModel";

type Target = Pick<
  StoredEntry,
  "status" | "type" | "startsAt" | "endsAt" | "deadline" | "sponsored"
>;

export type Hidden = "pending" | "archived" | "gone" | "sponsored" | "ended";

export const HIDDEN_REASONS: Record<Hidden, string> = {
  pending: "jest szkicem",
  archived: "jest w archiwum",
  gone: "został odrzucony albo wycofany",
  sponsored: "jest sponsorowany, a takie wpisy są teraz ukryte",
  ended: "ma już minione daty",
};

function hiddenOf(
  target: Target,
  sponsoring: boolean,
  now: number,
): Hidden | undefined {
  if (target.status === "rejected" || target.status === "withdrawn") {
    return "gone";
  }
  if (target.sponsored && !sponsoring) return "sponsored";
  if (target.status !== "published") return target.status;
  return hasEnded(target, now) ? "ended" : undefined;
}

/**
 * Why a merge leaves the public with less than it had: a published duplicate was on the list,
 * an archived one only had its page, which an archived or ended target still offers.
 */
export function lostByMerge(
  duplicate: StoredEntry["status"],
  target: Target,
  sponsoring: boolean,
  now: number,
): Hidden | undefined {
  const hidden = hiddenOf(target, sponsoring, now);
  if (duplicate === "published") return hidden;
  if (duplicate !== "archived") return undefined;
  return hidden === "archived" || hidden === "ended" ? undefined : hidden;
}
