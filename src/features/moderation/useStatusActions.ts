import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { hasEnded } from "../../../convex/lib/entryDates";
import type {
  ArchiveReason,
  EntryStatus,
  WithdrawReason,
} from "../../../convex/lib/enums";
import { formatDateTime } from "../../lib/dates";
import { errorCodeOf } from "../../lib/errors";
import { useSubmit } from "../account/useSubmit";
import type { StoredEntry } from "./editEntryModel";
import { PAST_FEATURE_MESSAGE } from "./entryFormModel";
import { serverMessage } from "./formSupport";
import type { Merged } from "./MergeOutcome";

export type StatusAction =
  | { kind: "publish" | "restore" | "reject" | "unfeature" }
  | { kind: "archive"; reason: Exclude<ArchiveReason, "expired"> }
  | { kind: "withdraw"; reason: Exclude<WithdrawReason, "duplicate"> }
  | { kind: "feature"; until: number }
  | { kind: "merge"; targetId: Id<"entries"> };

// Nothing was typed, so the message for a save ("copy your changes") would not fit.
const CONFLICT_MESSAGE =
  "Ktoś zmienił ten wpis w międzyczasie. Sprawdź jego stan i spróbuj ponownie.";
const MERGE_CONFLICT_MESSAGE =
  "Nie udało się scalić: któryś z wpisów zmienił się w międzyczasie. Sprawdź stan obu i spróbuj ponownie.";

const MOVED_MESSAGE = "Ktoś zmienił stan tego wpisu.";

/** A new object after every answer, so that focus moves again. */
export type Feedback =
  | {
      tone: "done";
      status: EntryStatus;
      text: string;
      merged?: Merged;
    }
  | { tone: "error" | "info"; text: string };

function resultOf(
  action: StatusAction,
  duplicate: StoredEntry,
): Omit<Extract<Feedback, { tone: "done" }>, "tone"> {
  switch (action.kind) {
    case "publish":
      return { status: "published", text: "Opublikowano." };
    case "restore":
      return { status: "published", text: "Przywrócono z archiwum." };
    case "archive":
      return { status: "archived", text: "Przeniesiono do archiwum." };
    case "reject":
      return { status: "rejected", text: "Odrzucono wpis." };
    case "withdraw":
      return { status: "withdrawn", text: "Wycofano wpis." };
    case "feature":
      return {
        status: "published",
        text: `Wyróżniono wpis do ${formatDateTime(action.until, "end")}.`,
      };
    case "unfeature":
      return { status: "published", text: "Zakończono wyróżnienie." };
    case "merge":
      return {
        status: "withdrawn",
        text: "Scalono wpisy.",
        // As it was before the merge withdrew it.
        merged: { targetId: action.targetId, duplicate },
      };
  }
}

function errorText(error: unknown, { kind }: StatusAction) {
  const code = errorCodeOf(error);
  if (code === "conflict") {
    return kind === "merge" ? MERGE_CONFLICT_MESSAGE : CONFLICT_MESSAGE;
  }
  // The server refuses a time to feature until only when it is not in the future.
  if (code === "invalid" && kind === "feature") return PAST_FEATURE_MESSAGE;
  return serverMessage(error);
}

export function useStatusActions(
  entry: StoredEntry,
  form: { showEnded: () => void; clearMessages: () => void },
) {
  const publish = useMutation(api.moderation.mutations.publishEntry);
  const archive = useMutation(api.moderation.mutations.archiveEntry);
  const reject = useMutation(api.moderation.mutations.rejectEntry);
  const withdraw = useMutation(api.moderation.mutations.withdrawEntry);
  const feature = useMutation(api.moderation.mutations.setFeatured);
  const merge = useMutation(api.moderation.mutations.mergeEntries);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const { busy, submit } = useSubmit();
  // For good: the status may come back later, by someone else's doing.
  if (feedback?.tone === "done" && feedback.status !== entry.status) {
    setFeedback(null);
  }

  function call(action: StatusAction): Promise<unknown> {
    const entryId = entry._id;
    switch (action.kind) {
      case "archive":
        return archive({ entryId, reason: action.reason });
      case "withdraw":
        return withdraw({ entryId, reason: action.reason });
      case "reject":
        return reject({ entryId });
      case "feature":
        return feature({ entryId, until: action.until });
      case "unfeature":
        return feature({ entryId, until: null });
      case "merge":
        return merge({ duplicateId: entryId, targetId: action.targetId });
      default:
        return publish({ entryId });
    }
  }

  function run(action: StatusAction) {
    if (busy) return;
    setFeedback(null);
    form.clearMessages();
    const publishes = action.kind === "publish" || action.kind === "restore";
    if (publishes && hasEnded(entry, Date.now())) return form.showEnded();
    void submit(
      () => call(action),
      () => setFeedback({ tone: "done", ...resultOf(action, entry) }),
      (error) => {
        // The server refuses these only for an ended entry, whatever the clock here says.
        if (errorCodeOf(error) === "invalid" && publishes) {
          return form.showEnded();
        }
        setFeedback({ tone: "error", text: errorText(error, action) });
      },
    );
  }

  return {
    run,
    busy,
    feedback,
    dismiss: () => setFeedback(null),
    reportMoved: () => setFeedback({ tone: "info", text: MOVED_MESSAGE }),
  };
}

export type StatusActionsState = ReturnType<typeof useStatusActions>;
