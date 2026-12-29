import { useConvexConnectionState, useQuery } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import type { RawItemState } from "../../../convex/lib/enums";
import { SubmitButton } from "../account/SubmitButton";
import { EntryForm } from "./EntryForm";
import type { FieldErrors } from "./entryFormModel";
import { LINK_CLASS } from "./linkClass";
import { RawItem, type RawItemDetails } from "./RawItem";
import { useNewEntry, type Done } from "./useNewEntry";

const WAITING_MESSAGE =
  "Brak połączenia. Zapis wciąż czeka i dokończy się po powrocie sieci. Nie zamykaj ani nie odświeżaj tej strony i nie dodawaj tego wpisu drugi raz.";

const isOpen = (state: RawItemState) =>
  state === "manual" || state === "waiting_ai";

// A half-typed date has an empty value, so it would be saved as no date at all.
function incompleteDates(form: HTMLFormElement): FieldErrors {
  const inputs = form.querySelectorAll<HTMLInputElement>(
    'input[type="date"], input[type="time"]',
  );
  return Object.fromEntries(
    [...inputs]
      .filter((input) => input.validity.badInput)
      .map((input) => [
        input.name,
        input.type === "date"
          ? "Uzupełnij datę do końca."
          : "Uzupełnij godzinę do końca.",
      ]),
  );
}

function resultText({ kind }: Done) {
  if (kind === "draft") return "Zapisano jako szkic.";
  return kind === "dismissed" ? "Pozycja odrzucona." : "Opublikowano.";
}

function Result({ done }: { done: Done }) {
  return (
    <>
      <p>
        {resultText(done)}
        {done.kind === "published" && (
          <>
            {" "}
            <Link to={`/w/${done.slug}`} className={LINK_CLASS}>
              Zobacz na stronie
            </Link>
          </>
        )}
      </p>
      <p>
        <Link to="/panel" className={LINK_CLASS}>
          Wróć do kolejki
        </Link>
      </p>
    </>
  );
}

function Editor({
  item,
  takeFocus = false,
  onDone,
}: {
  item?: RawItemDetails;
  takeFocus?: boolean;
  onDone?: () => void;
}) {
  const entry = useNewEntry(item);
  const [focusOnMount] = useState(takeFocus);
  const { problem, done, busy } = entry;
  const { isWebSocketConnected } = useConvexConnectionState();
  const form = useRef<HTMLFormElement>(null);
  const message = useRef<HTMLDivElement>(null);
  const result = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (problem.message) return message.current?.focus();
    if (Object.keys(problem.errors).length === 0) return;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [problem]);

  useEffect(() => {
    if (done) result.current?.focus();
  }, [done]);

  useEffect(() => {
    if (done) onDone?.();
  }, [done, onDone]);

  useEffect(() => {
    if (!focusOnMount) return;
    form.current?.querySelector<HTMLElement>("select, input")?.focus();
  }, [focusOnMount]);

  const usedMeanwhile = !done && !busy && item && !isOpen(item.state);
  const save = (publish: boolean) =>
    entry.save(publish, incompleteDates(form.current!));

  return (
    <div className="space-y-4">
      {/* Both regions stay mounted: screen readers often skip one that appears with its text. */}
      <div
        ref={result}
        role="status"
        tabIndex={-1}
        className="rounded focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        {done && <Result done={done} />}
      </div>
      {!done && (
        // `post`: a submit that escaped the handler must not put the fields in the URL.
        <form
          ref={form}
          method="post"
          noValidate
          onSubmit={(event) => event.preventDefault()}
          className="space-y-4"
        >
          <EntryForm
            values={entry.values}
            errors={problem.errors}
            onChange={(patch) =>
              entry.change(patch, incompleteDates(form.current!))
            }
            sponsoring={entry.sponsoring}
            noCrosspostLocked={entry.noCrosspostLocked}
            disabled={busy}
          />
          <div
            ref={message}
            role="status"
            tabIndex={-1}
            className="rounded text-sm text-red-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            {busy && !isWebSocketConnected ? (
              <p>{WAITING_MESSAGE}</p>
            ) : (
              <>
                {usedMeanwhile && <p>Ta pozycja została już obsłużona.</p>}
                {problem.message && <p>{problem.message}</p>}
              </>
            )}
          </div>
          {/* No submit button: Enter in a field must not publish by accident. */}
          <div className="flex flex-wrap gap-2">
            <SubmitButton type="button" busy={busy} onClick={() => save(true)}>
              Opublikuj
            </SubmitButton>
            <SubmitButton
              type="button"
              variant="secondary"
              busy={busy}
              onClick={() => save(false)}
            >
              Zapisz jako szkic
            </SubmitButton>
            {item && (
              <SubmitButton
                type="button"
                variant="danger"
                busy={busy}
                onClick={entry.dismissItem}
              >
                Odrzuć pozycję
              </SubmitButton>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

function FromRawItem({ rawItemId }: { rawItemId: string }) {
  const item = useQuery(api.moderation.queries.getRawItem, { rawItemId });
  // Stays true: someone else using the item must not remove the typed text.
  const [wasOpen, setWasOpen] = useState(false);
  if (item && isOpen(item.state) && !wasOpen) setWasOpen(true);

  return (
    <>
      <div role="status">
        {item === undefined && <p>Wczytuję…</p>}
        {item === null && <p>Nie ma takiej pozycji.</p>}
        {item && !wasOpen && (
          <p>
            {item.state === "discarded"
              ? "Ta pozycja jest odrzucona."
              : "Ta pozycja została już obsłużona."}
          </p>
        )}
      </div>
      {item && <RawItem item={item} />}
      {item && wasOpen && <Editor item={item} />}
    </>
  );
}

// The menu link leads here again: a saved form makes way, typed text stays.
function Blank({ takeFocus }: { takeFocus: boolean }) {
  const { key } = useLocation();
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [form, setForm] = useState(0);
  const saved = useCallback(() => setSavedAt(key), [key]);
  if (savedAt !== null && savedAt !== key) {
    setSavedAt(null);
    setForm(form + 1);
  }
  return <Editor key={form} takeFocus={takeFocus} onDone={saved} />;
}

export default function NewEntry() {
  const [params] = useSearchParams();
  const { key } = useLocation();
  const [arrivedAt] = useState(key);
  const rawItemId = params.get("surowa");
  // On arrival the heading has the focus; a later form takes it itself.
  if (rawItemId === null) return <Blank takeFocus={key !== arrivedAt} />;
  return <FromRawItem key={rawItemId} rawItemId={rawItemId} />;
}
