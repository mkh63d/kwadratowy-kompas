import { useConvexConnectionState } from "convex/react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { EntryStatus } from "../../../convex/lib/enums";
import { Field } from "../../components/ui/Field";
import { Select } from "../../components/ui/Select";
import { SubmitButton } from "../account/SubmitButton";
import type { StoredEntry } from "./editEntryModel";
import { FeatureEntry } from "./FeatureEntry";
import { FinalAction } from "./FinalAction";
import { WAITING_MESSAGE } from "./formSupport";
import { REASON_LABELS, WITHDRAW_REASONS } from "./labels";
import { MergeEntry } from "./MergeEntry";
import { MergeOutcome } from "./MergeOutcome";
import { NewTabLink } from "./NewTabLink";
import { once } from "./once";
import type { StatusAction, StatusActionsState } from "./useStatusActions";

const UNSAVED_MESSAGE =
  "Masz niezapisane zmiany. Zapisz je, żeby użyć tych przycisków.";
const REJECT_WARNING =
  "Odrzucenie jest ostateczne: tego wpisu nie da się potem opublikować.";
const WITHDRAW_WARNING =
  "Wycofanie jest ostateczne: wpis zniknie ze strony i nie da się go przywrócić.";

/** What the server accepts in each status; a rejected or withdrawn entry takes nothing. */
const ACTIONS: Record<
  EntryStatus,
  {
    buttons: { label: string; action: StatusAction }[];
    final?: "reject" | "withdraw";
    feature?: boolean;
    merge?: boolean;
  }
> = {
  pending: {
    buttons: [{ label: "Opublikuj", action: { kind: "publish" } }],
    final: "reject",
  },
  published: {
    buttons: [
      {
        label: "Przenieś do archiwum",
        action: { kind: "archive", reason: "manual" },
      },
      {
        label: "Archiwizuj jako odwołane",
        action: { kind: "archive", reason: "cancelled" },
      },
    ],
    final: "withdraw",
    feature: true,
    merge: true,
  },
  archived: {
    buttons: [{ label: "Przywróć z archiwum", action: { kind: "restore" } }],
    final: "withdraw",
    merge: true,
  },
  rejected: { buttons: [] },
  withdrawn: { buttons: [] },
};

type Shared = {
  version: string;
  blockedBy?: string;
  busy: boolean;
};

function Withdraw({
  onConfirm,
  version,
  ...shared
}: Shared & { onConfirm: (action: StatusAction) => void }) {
  const [reason, setReason] = useState<(typeof WITHDRAW_REASONS)[number] | "">(
    "",
  );
  const [missing, setMissing] = useState(false);
  const select = useRef<HTMLSelectElement>(null);

  return (
    <FinalAction
      {...shared}
      title="Wycofanie"
      warning={WITHDRAW_WARNING}
      label="Wycofaj wpis"
      confirmLabel="Tak, wycofaj na zawsze"
      version={`${version} ${reason}`}
      ready={() => {
        setMissing(!reason);
        if (!reason) select.current?.focus();
        return !!reason;
      }}
      onConfirm={() => {
        if (reason) onConfirm({ kind: "withdraw", reason });
      }}
    >
      <Field
        label="Powód wycofania"
        error={missing ? "Wybierz powód wycofania." : undefined}
      >
        <Select
          ref={select}
          value={reason}
          disabled={shared.busy}
          onChange={(event) => {
            setReason(event.target.value as typeof reason);
            setMissing(false);
          }}
        >
          <option value="">Wybierz…</option>
          {WITHDRAW_REASONS.map((value) => (
            <option key={value} value={value}>
              {REASON_LABELS[value]}
            </option>
          ))}
        </Select>
      </Field>
    </FinalAction>
  );
}

export function StatusActions({
  entry,
  actions,
  unsaved,
  onRun,
}: {
  entry: StoredEntry;
  actions: StatusActionsState;
  unsaved: boolean;
  onRun: (action: StatusAction) => void;
}) {
  const { busy, feedback, reportMoved } = actions;
  const { buttons, final, feature, merge } = ACTIONS[entry.status];
  const { isWebSocketConnected } = useConvexConnectionState();
  const noteId = useId();
  const blockedBy = unsaved && final ? noteId : undefined;
  const region = useRef<HTMLDivElement>(null);
  const shownStatus = useRef(entry.status);

  // Someone else's change can remove the focused button. A closed entry has its own note.
  useLayoutEffect(() => {
    if (shownStatus.current === entry.status) return;
    shownStatus.current = entry.status;
    // One's own action changes the status while busy, or together with its result.
    if (!final || busy || feedback?.tone === "done") return;
    const focused = document.activeElement;
    if (!focused || focused === document.body) {
      region.current?.focus({ preventScroll: true });
      reportMoved();
    }
  }, [entry.status, final, busy, feedback, reportMoved]);

  useEffect(() => {
    if (feedback) region.current?.focus();
  }, [feedback]);

  let message: ReactNode = null;
  if (busy && !isWebSocketConnected) {
    message = <p className="text-red-700">{WAITING_MESSAGE}.</p>;
  } else if (feedback) {
    message = (
      <>
        <p className={feedback.tone === "error" ? "text-red-700" : undefined}>
          {feedback.text}
          {feedback.tone === "done" && entry.status === "published" && (
            <>
              {" "}
              <NewTabLink to={`/w/${entry.slug}`}>Zobacz na stronie</NewTabLink>
            </>
          )}
        </p>
        {feedback.tone === "done" && feedback.merged && (
          <MergeOutcome {...feedback.merged} />
        )}
      </>
    );
  }

  const shared = { version: String(entry.updatedAt), blockedBy, busy };

  return (
    <div className="space-y-4">
      {final && <h2 className="text-base font-semibold">Działania</h2>}
      {blockedBy && (
        <p id={noteId} className="text-sm">
          {UNSAVED_MESSAGE}
        </p>
      )}
      <div
        ref={region}
        role="status"
        tabIndex={-1}
        className="rounded text-sm wrap-anywhere focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        {message}
      </div>
      {buttons.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {buttons.map(({ label, action }) => (
            <SubmitButton
              key={label}
              type="button"
              variant="secondary"
              busy={busy}
              aria-disabled={busy || unsaved}
              aria-describedby={blockedBy}
              onClick={once(() => onRun(action))}
            >
              {label}
            </SubmitButton>
          ))}
        </div>
      )}
      {feature && (
        <FeatureEntry
          featuredUntil={entry.featuredUntil}
          busy={busy}
          blockedBy={blockedBy}
          onFeature={(until) => onRun({ kind: "feature", until })}
          onEnd={() => onRun({ kind: "unfeature" })}
        />
      )}
      {merge && (
        <MergeEntry
          entry={entry}
          busy={busy}
          blockedBy={blockedBy}
          onMerge={(targetId) => onRun({ kind: "merge", targetId })}
        />
      )}
      {final === "reject" && (
        <FinalAction
          {...shared}
          title="Odrzucenie"
          warning={REJECT_WARNING}
          label="Odrzuć wpis"
          confirmLabel="Tak, odrzuć na zawsze"
          onConfirm={() => onRun({ kind: "reject" })}
        />
      )}
      {final === "withdraw" && <Withdraw {...shared} onConfirm={onRun} />}
    </div>
  );
}
