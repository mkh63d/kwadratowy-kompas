import { useConvexConnectionState, useQuery } from "convex/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import { Card } from "../../components/ui/Card";
import { formatDateTime } from "../../lib/dates";
import { SubmitButton } from "../account/SubmitButton";
import type { StoredEntry } from "./editEntryModel";
import { EntryForm } from "./EntryForm";
import {
  incompleteDates,
  useProblemFocus,
  WAITING_MESSAGE,
} from "./formSupport";
import { ItemDate } from "./ItemDate";
import { ENTRY_STATE_LABELS } from "./labels";
import { LINK_CLASS } from "./linkClass";
import { SourceUrl } from "./SourceUrl";
import { useEditEntry } from "./useEditEntry";

const READ_ONLY_NOTES: Partial<Record<StoredEntry["status"], string>> = {
  rejected: "Ten wpis jest odrzucony i nie można go zmieniać.",
  withdrawn: "Ten wpis jest wycofany i nie można go zmieniać.",
};

// Everything here comes from outside: it is rendered as text, never as markup.
function SourceItem({ item }: { item: NonNullable<StoredEntry["rawItem"]> }) {
  return (
    <Card className="space-y-2">
      <h2 className="text-base font-semibold">Pozycja źródłowa</h2>
      <p className="text-sm wrap-break-word text-slate-600">
        {item.sourceName}
        <ItemDate item={item} />
      </p>
      {item.erased ? (
        <p className="text-sm">Treść tej pozycji została usunięta.</p>
      ) : (
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">
          {item.excerpt}
        </p>
      )}
      {item.url && <SourceUrl url={item.url} />}
    </Card>
  );
}

// A new tab, so that the typed text is not lost.
function NewTabLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} target="_blank" rel="noreferrer" className={LINK_CLASS}>
      {children}
      <span className="sr-only"> (otwiera się w nowej karcie)</span>
    </Link>
  );
}

function Summary({ entry }: { entry: StoredEntry }) {
  return (
    <div className="space-y-2 text-sm wrap-anywhere">
      <p className="text-slate-600">
        {ENTRY_STATE_LABELS[entry.status]} · {entry.sourceName} · ostatnia
        zmiana:{" "}
        <time dateTime={new Date(entry.updatedAt).toISOString()}>
          {formatDateTime(entry.updatedAt)}
        </time>
      </p>
      {(entry.status === "published" || entry.status === "archived") && (
        <p>
          <NewTabLink to={`/w/${entry.slug}`}>Zobacz na stronie</NewTabLink>
        </p>
      )}
    </div>
  );
}

// The focused field or button can stop working when someone else ends the entry.
function useFocusWhenClosed(closed: boolean) {
  const note = useRef<HTMLDivElement>(null);
  const wasClosed = useRef(closed);
  useLayoutEffect(() => {
    const focused = document.activeElement;
    const lost =
      !focused || focused === document.body || focused.matches(":disabled");
    if (closed && !wasClosed.current && lost) note.current?.focus();
    wasClosed.current = closed;
  }, [closed]);
  return note;
}

function Editor({ entry }: { entry: StoredEntry }) {
  const edit = useEditEntry(entry);
  const { problem, notice, busy } = edit;
  const { isWebSocketConnected } = useConvexConnectionState();
  const form = useRef<HTMLFormElement>(null);
  const message = useRef<HTMLDivElement>(null);
  const closedNote = READ_ONLY_NOTES[entry.status];
  // Typed text stays usable, so that it can be copied out.
  const readOnly = closedNote !== undefined && !edit.unsaved;
  const note = useFocusWhenClosed(readOnly);
  useProblemFocus(problem, form, message);

  const changeFromForm = (patch: Parameters<typeof edit.change>[0]) =>
    edit.change(patch, incompleteDates(form.current!));

  return (
    <div className="space-y-4">
      <Summary entry={entry} />
      <div
        ref={note}
        role="status"
        tabIndex={-1}
        className="space-y-2 rounded text-sm wrap-anywhere focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        {closedNote && <p>{closedNote}</p>}
        {entry.mergedInto && (
          <p>
            Scalono z wpisem:{" "}
            <NewTabLink to={`/panel/wpisy/${entry.mergedInto._id}`}>
              {entry.mergedInto.title}
            </NewTabLink>
          </p>
        )}
      </div>
      {entry.rawItem && <SourceItem item={entry.rawItem} />}
      {/* `post`: a submit that escaped the handler must not put the fields in the URL. */}
      <form
        ref={form}
        method="post"
        noValidate
        aria-label="Treść wpisu"
        onSubmit={(event) => event.preventDefault()}
        // A half-typed date changes no value, yet is already unsaved input.
        onKeyUp={(event) => {
          const { type } = event.target as HTMLInputElement;
          if (type === "date" || type === "time") changeFromForm({});
        }}
        className="space-y-4"
      >
        <EntryForm
          values={edit.values}
          errors={problem.errors}
          onChange={changeFromForm}
          sponsoring={edit.offersSponsored}
          noCrosspostLocked={edit.noCrosspostLocked}
          disabled={busy || readOnly}
        />
        <div
          ref={message}
          role="status"
          tabIndex={-1}
          className="rounded text-sm focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          {busy && !isWebSocketConnected ? (
            <p className="text-red-700">{WAITING_MESSAGE}.</p>
          ) : (
            <>
              {problem.message && (
                <p className="text-red-700">{problem.message}</p>
              )}
              {notice && <p>{notice}</p>}
            </>
          )}
        </div>
        {/* No submit button: Enter in a field must not change a public entry by accident. */}
        {!readOnly && (
          <SubmitButton
            type="button"
            busy={busy}
            onClick={() => edit.save(incompleteDates(form.current!))}
          >
            Zapisz zmiany
          </SubmitButton>
        )}
      </form>
    </div>
  );
}

function Entry({ entryId }: { entryId: string }) {
  const entry = useQuery(api.moderation.queries.getEntry, { entryId });
  return (
    <>
      <div role="status">
        {entry === undefined && <p>Wczytuję…</p>}
        {entry === null && <p>Nie ma takiego wpisu.</p>}
      </div>
      {entry === null && (
        <p>
          <Link to="/panel/wpisy" className={LINK_CLASS}>
            Wróć do listy wpisów
          </Link>
        </p>
      )}
      {entry && <Editor entry={entry} />}
    </>
  );
}

export default function EntryPage() {
  const { entryId = "" } = useParams();
  // Another address means another entry: nothing typed may carry over.
  return <Entry key={entryId} entryId={entryId} />;
}
