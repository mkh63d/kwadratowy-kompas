import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useNow } from "../entries/useNow";
import { HIDDEN_REASONS, lostByMerge, type Shown } from "./mergeVisibility";
import { NewTabLink } from "./NewTabLink";

export type Merged = { targetId: Id<"entries">; duplicate: Shown };

/** The target may have changed between the confirmation and the merge, so it is read again. */
export function MergeOutcome({ targetId, duplicate }: Merged) {
  const target = useQuery(api.moderation.queries.getEntry, {
    entryId: targetId,
  });
  // Someone can merge the target further; the event is then where that chain ends.
  const further = target?.mergedInto;
  const last = useQuery(
    api.moderation.queries.getEntry,
    further ? { entryId: further._id } : "skip",
  );
  const sponsoring =
    useQuery(api.switches.queries.publicState, {})?.sponsoring === true;
  const now = useNow();
  const current = further ? last : target;
  if (!current) return null;
  const lost = lostByMerge(duplicate, current, sponsoring, now);
  if (!further && !lost) return null;
  return (
    <p className={lost ? "on-paper rounded-field border px-3 py-2" : undefined}>
      {further && "Wpis, który został, scalono potem z innym. "}
      {lost
        ? `Uwaga: wpis, w którym jest teraz to wydarzenie, ${HIDDEN_REASONS[lost]}, więc na stronie nie ma tego, co było na niej przed scaleniem. `
        : "To wydarzenie jest teraz we wpisie: "}
      <NewTabLink to={`/panel/wpisy/${current._id}`}>
        Otwórz „{current.title}”
      </NewTabLink>
    </p>
  );
}
