import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { EntryStatus } from "../../../convex/lib/enums";
import { useNow } from "../entries/useNow";
import { HIDDEN_REASONS, lostByMerge } from "./mergeVisibility";
import { NewTabLink } from "./NewTabLink";

/** The target may have changed between the confirmation and the merge, so it is read again. */
export function MergeOutcome({
  targetId,
  from,
}: {
  targetId: Id<"entries">;
  from: EntryStatus;
}) {
  const target = useQuery(api.moderation.queries.getEntry, {
    entryId: targetId,
  });
  const sponsoring =
    useQuery(api.switches.queries.publicState, {})?.sponsoring === true;
  const now = useNow();
  const lost = target && lostByMerge(from, target, sponsoring, now);
  if (!target || !lost) return null;
  return (
    <p className="text-amber-800">
      Uwaga: wpis, który został, {HIDDEN_REASONS[lost]}, więc na stronie nie ma
      tego, co było na niej przed scaleniem.{" "}
      <NewTabLink to={`/panel/wpisy/${targetId}`}>
        Otwórz „{target.title}”
      </NewTabLink>
    </p>
  );
}
