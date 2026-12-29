import { useQuery } from "convex/react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "../../../convex/_generated/api";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { SubmitButton } from "../account/SubmitButton";
import { CHOICE_CLASS, CHOICE_LABEL_CLASS } from "../moderation/choiceClass";
import { once } from "../moderation/once";
import {
  BACKLOG_CHOICES,
  backlogScope,
  describeBacklog,
  type BacklogMode,
} from "./model";
import { WARNING_CLASS } from "./warningClass";
import type { SwitchChange } from "./useSwitchChange";

const CHOOSE_MESSAGE = "Wybierz, co zrobić z czekającymi pozycjami.";

export function ChangePanel({
  id,
  switchKey,
  name,
  target,
  state,
}: {
  id: string;
  switchKey: string;
  name: string;
  target: boolean;
  state: SwitchChange;
}) {
  const scope = target ? backlogScope(switchKey) : null;
  const backlog = useQuery(
    api.switches.queries.backlog,
    scope ? { key: switchKey } : "skip",
  );
  const [mode, setMode] = useState<BacklogMode | null>(null);
  const [reason, setReason] = useState("");
  const [unchosen, setUnchosen] = useState(false);
  const panel = useRef<HTMLFormElement>(null);
  const errorId = useId();
  const counting = scope !== null && backlog === undefined;
  const asks = scope !== null && backlog !== undefined && backlog.count > 0;
  const { busy } = state;
  // A question that comes back is a new one: the count and the cost may be far from what was seen.
  if (!asks && (mode || unchosen)) {
    setMode(null);
    setUnchosen(false);
  }

  // The group rather than a field, so that what stands above the fields is read first.
  useEffect(() => panel.current?.focus(), []);

  function confirm(event: FormEvent) {
    event.preventDefault();
    if (counting) return;
    if (asks && !mode) {
      setUnchosen(true);
      panel.current?.querySelector<HTMLElement>('input[type="radio"]')?.focus();
      return;
    }
    state.confirm(name, reason, asks ? mode! : undefined);
  }

  return (
    <form
      id={id}
      ref={panel}
      tabIndex={-1}
      role="group"
      aria-label={`${target ? "Włącz" : "Wyłącz"}: ${name}`}
      onSubmit={confirm}
      onKeyDown={(event) => {
        if (event.key === "Escape") state.close();
      }}
      className="space-y-4 rounded"
    >
      {switchKey === "registration" && target && (
        <p className={WARNING_CLASS}>
          Po włączeniu każdy może założyć konto. Włącz tylko na czas zakładania
          konta i od razu wyłącz.
        </p>
      )}
      <div role="status">{counting && <p>Wczytuję…</p>}</div>
      {asks && (
        <fieldset
          className="space-y-2 text-sm"
          aria-describedby={unchosen ? errorId : undefined}
        >
          <legend className="font-medium">
            Co zrobić z pozycjami, które już czekają?
          </legend>
          <p aria-live="polite">{describeBacklog(backlog)}</p>
          {BACKLOG_CHOICES[scope].map((choice) => (
            <label
              key={choice.mode}
              className={`items-start py-1 ${CHOICE_LABEL_CLASS}`}
            >
              <input
                type="radio"
                className={CHOICE_CLASS}
                name={`${id}-mode`}
                checked={mode === choice.mode}
                onChange={() => {
                  if (busy) return;
                  setMode(choice.mode);
                  setUnchosen(false);
                }}
              />
              <span>
                <span className="block font-medium">{choice.label}</span>
                <span className="text-muted block">{choice.hint}</span>
              </span>
            </label>
          ))}
          {unchosen && (
            <p id={errorId} role="alert" className="error-text">
              {CHOOSE_MESSAGE}
            </p>
          )}
        </fieldset>
      )}
      <Field
        label="Powód (opcjonalnie)"
        hint="Zobaczą go w historii inni administratorzy."
      >
        <Input
          value={reason}
          maxLength={200}
          readOnly={busy}
          onChange={(event) => setReason(event.target.value)}
        />
      </Field>
      <div role="status" className="text-sm">
        {state.error && <p className="error-text">{state.error}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <SubmitButton
          busy={busy}
          aria-disabled={busy || counting}
          onClick={(event) => {
            if (event.detail > 1) event.preventDefault();
          }}
        >
          {target ? "Tak, włącz" : "Tak, wyłącz"}
        </SubmitButton>
        <SubmitButton
          type="button"
          variant="secondary"
          busy={false}
          aria-disabled={busy}
          onClick={once(state.close)}
        >
          Anuluj
        </SubmitButton>
      </div>
    </form>
  );
}
