import { useConvexConnectionState, useQuery } from "convex/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import type { RawItemState } from "../../../convex/lib/enums";
import { SubmitButton } from "../account/SubmitButton";
import { EntryForm } from "./EntryForm";
import { FillSummary } from "./FillSummary";
import { holdFocus } from "./focusCover";
import {
  incompleteDates,
  useProblemFocus,
  WAITING_MESSAGE,
} from "./formSupport";
import { LINK_CLASS } from "./linkClass";
import { RawItem, type RawItemDetails } from "./RawItem";
import { SourceText } from "./SourceText";
import { useAskAi } from "./useAskAi";
import { useNewEntry, type Done } from "./useNewEntry";

const isOpen = (state: RawItemState) =>
  state === "manual" || state === "waiting_ai";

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
            <Link to={`/w/${done.slug}`} className="link">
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
  sourceOpen = false,
  onSourceOpenChange,
}: {
  item?: RawItemDetails;
  takeFocus?: boolean;
  onDone?: () => void;
  sourceOpen?: boolean;
  onSourceOpenChange?: (open: boolean) => void;
}) {
  const entry = useNewEntry(item);
  const ai = useAskAi(item);
  const [openedAt] = useState(() => Date.now());
  const [focusOnMount] = useState(takeFocus);
  const { problem, done, busy } = entry;
  const { isWebSocketConnected } = useConvexConnectionState();
  const form = useRef<HTMLFormElement>(null);
  const message = useRef<HTMLDivElement>(null);
  const result = useRef<HTMLDivElement>(null);

  useProblemFocus(problem, form, message);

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

  const settle = useRef<() => void>(undefined);
  // Declared first, so that it runs after the render that the next effect asks for.
  useLayoutEffect(() => {
    settle.current?.();
    settle.current = undefined;
  });
  // Not while saving: the form would then show other values than the ones on their way.
  // Nor once someone has used the item.
  useLayoutEffect(() => {
    if (item?.fill.status !== "filled" || !isOpen(item.state)) return;
    if (busy || !form.current) return;
    const hold = holdFocus(form.current);
    if (entry.takeResult(item.fill, incompleteDates(form.current))) {
      settle.current = hold;
    }
  });

  const usedMeanwhile = !done && !busy && item && !isOpen(item.state);
  const save = (publish: boolean) =>
    entry.save(publish, incompleteDates(form.current!));

  return (
    <div className="space-y-4">
      {/* Both regions stay mounted: screen readers often skip one that appears with its text. */}
      <div ref={result} role="status" tabIndex={-1} className="rounded">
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
          {item && (
            <FillSummary
              formRef={form}
              item={item}
              form={entry.form}
              open={isOpen(item.state)}
              used={!!usedMeanwhile}
              now={openedAt}
              saving={busy}
              asking={ai.asking}
              offline={ai.asking && !isWebSocketConnected}
              refusal={ai.refusal}
              onAsk={() => {
                if (!busy) ai.ask();
              }}
              onFillEmpty={() => {
                if (item.fill.status !== "filled") return;
                entry.fillBlanks(item.fill, incompleteDates(form.current!));
              }}
            />
          )}
          {item && !item.erased && onSourceOpenChange && (
            <SourceText
              text={item.text}
              open={sourceOpen}
              onOpenChange={onSourceOpenChange}
            />
          )}
          <EntryForm
            values={entry.values}
            errors={entry.errors}
            onChange={(patch) =>
              entry.change(patch, incompleteDates(form.current!))
            }
            sponsoring={entry.sponsoring}
            noCrosspostLocked={entry.noCrosspostLocked}
            disabled={busy}
            marks={{
              form: entry.form,
              undated: item?.postedAt === undefined,
              onConfirm: entry.confirm,
            }}
          />
          <div
            ref={message}
            role="status"
            tabIndex={-1}
            className="rounded text-sm"
          >
            {busy && !isWebSocketConnected ? (
              <p className="error-text">
                {WAITING_MESSAGE} i nie dodawaj tego wpisu drugi raz.
              </p>
            ) : (
              <>
                {usedMeanwhile && (
                  <p className="error-text">
                    Ta pozycja została już obsłużona.
                  </p>
                )}
                {problem.message && (
                  <p className="error-text">{problem.message}</p>
                )}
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
  const [sourceOpen, setSourceOpen] = useState(false);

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
      {item && <RawItem item={item} textHidden={sourceOpen} />}
      {item && wasOpen && (
        <Editor
          item={item}
          sourceOpen={sourceOpen}
          onSourceOpenChange={setSourceOpen}
        />
      )}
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
