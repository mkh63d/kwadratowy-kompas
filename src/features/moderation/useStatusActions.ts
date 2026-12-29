import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { hasEnded } from "../../../convex/lib/entryDates";
import type {
  ArchiveReason,
  EntryStatus,
  WithdrawReason,
} from "../../../convex/lib/enums";
import { errorCodeOf } from "../../lib/errors";
import { useSubmit } from "../account/useSubmit";
import type { StoredEntry } from "./editEntryModel";
import { serverMessage } from "./formSupport";

export type StatusAction =
  | { kind: "publish" | "restore" | "reject" }
  | { kind: "archive"; reason: Exclude<ArchiveReason, "expired"> }
  | { kind: "withdraw"; reason: Exclude<WithdrawReason, "duplicate"> };

// Nothing was typed, so the message for a save ("copy your changes") would not fit.
const CONFLICT_MESSAGE =
  "Ktoś zmienił ten wpis w międzyczasie. Sprawdź jego stan i spróbuj ponownie.";

const RESULTS: Record<
  StatusAction["kind"],
  { status: EntryStatus; text: string }
> = {
  publish: { status: "published", text: "Opublikowano." },
  restore: { status: "published", text: "Przywrócono z archiwum." },
  archive: { status: "archived", text: "Przeniesiono do archiwum." },
  reject: { status: "rejected", text: "Odrzucono wpis." },
  withdraw: { status: "withdrawn", text: "Wycofano wpis." },
};

/** A new object after every answer, so that focus moves again. */
export type Feedback =
  { ok: true; status: EntryStatus; text: string } | { ok: false; text: string };

export function useStatusActions(
  entry: StoredEntry,
  form: { showEnded: () => void; clearMessages: () => void },
) {
  const publish = useMutation(api.moderation.mutations.publishEntry);
  const archive = useMutation(api.moderation.mutations.archiveEntry);
  const reject = useMutation(api.moderation.mutations.rejectEntry);
  const withdraw = useMutation(api.moderation.mutations.withdrawEntry);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const { busy, submit } = useSubmit();

  function call(action: StatusAction): Promise<unknown> {
    const entryId = entry._id;
    switch (action.kind) {
      case "archive":
        return archive({ entryId, reason: action.reason });
      case "withdraw":
        return withdraw({ entryId, reason: action.reason });
      case "reject":
        return reject({ entryId });
      default:
        return publish({ entryId });
    }
  }

  function run(action: StatusAction) {
    if (busy) return;
    setFeedback(null);
    form.clearMessages();
    const ended = () =>
      (action.kind === "publish" || action.kind === "restore") &&
      hasEnded(entry, Date.now());
    if (ended()) return form.showEnded();
    void submit(
      () => call(action),
      () => setFeedback({ ok: true, ...RESULTS[action.kind] }),
      (error) => {
        const code = errorCodeOf(error);
        // It can have ended while the request was on its way.
        if (code === "invalid" && ended()) return form.showEnded();
        const text =
          code === "conflict" ? CONFLICT_MESSAGE : serverMessage(error);
        setFeedback({ ok: false, text });
      },
    );
  }

  return { run, busy, feedback, dismiss: () => setFeedback(null) };
}

export type StatusActionsState = ReturnType<typeof useStatusActions>;
