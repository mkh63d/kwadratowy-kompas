import { useEffect, useId, useRef, useState } from "react";
import type { Role } from "../../../convex/lib/enums";
import { ROLE_RANK } from "../../app/roleRank";
import { SubmitButton } from "../account/SubmitButton";
import { CHOICE_CLASS, CHOICE_LABEL_CLASS } from "../moderation/choiceClass";
import { once } from "../moderation/once";
import { accountName, ROLE_LABELS, type Account } from "./account";

const ROLES = Object.keys(ROLE_LABELS) as Role[];

const UNCONFIRMED = "Wyższą rolę nadasz, gdy ta osoba potwierdzi swój e-mail.";

const OWN_LOSS: Record<Exclude<Role, "admin">, string> = {
  moderator: "Stracisz przełączniki i konta, także tę stronę.",
  user: "Stracisz dostęp do całego panelu, także do tej strony.",
};

export function RolePanel({
  account,
  own,
  busy,
  failure,
  onSave,
  onCancel,
}: {
  account: Account;
  own: boolean;
  busy: boolean;
  failure: string | null;
  onSave: (role: Role) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<Role | null>(null);
  const [seen, setSeen] = useState(account.role);
  const [moved, setMoved] = useState(false);
  // While saving, the change that arrives is this person's own.
  if (!busy && seen !== account.role) {
    setSeen(account.role);
    setPicked(null);
    setMoved(true);
  }
  const current = account.role;
  const role = picked ?? current;
  const same = role === current;
  const name = accountName(account);
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const noteId = useId();
  const unconfirmedId = useId();

  useEffect(() => {
    fieldset.current?.querySelector<HTMLInputElement>(":checked")?.focus();
  }, []);

  const blocked = (option: Role) =>
    !account.emailConfirmed && ROLE_RANK[option] > ROLE_RANK[current];

  return (
    <div className="space-y-4">
      <fieldset ref={fieldset} className="space-y-2">
        <legend className="text-sm font-medium">
          Rola konta<span className="sr-only">: {name}</span>
        </legend>
        {!account.emailConfirmed && (
          <p id={unconfirmedId} className="text-sm">
            {UNCONFIRMED}
          </p>
        )}
        {ROLES.map((option) => (
          <label
            key={option}
            className={`items-start py-1 ${CHOICE_LABEL_CLASS}`}
          >
            <input
              type="radio"
              name={`role-${account.userId}`}
              value={option}
              checked={option === role}
              disabled={busy || blocked(option)}
              aria-describedby={blocked(option) ? unconfirmedId : undefined}
              onChange={() => {
                setPicked(option);
                setMoved(false);
              }}
              className={CHOICE_CLASS}
            />
            <span>
              <span className="font-medium">
                {ROLE_LABELS[option].name}
                {option === current && " (teraz)"}
              </span>
              <span className="text-muted block">
                {ROLE_LABELS[option].can}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div role="status" className="space-y-2 text-sm">
        {moved && (
          <p>
            Ktoś zmienił w międzyczasie rolę tego konta. Teraz:{" "}
            {ROLE_LABELS[current].name}.
          </p>
        )}
        {failure && <p className="error-text">{failure}</p>}
      </div>
      <div id={noteId} className="space-y-2 text-sm">
        {same ? (
          <p className="text-muted">Wybierz inną rolę, żeby zapisać.</p>
        ) : (
          <>
            <p className="font-medium">
              Zmiana roli konta {name}: z „{ROLE_LABELS[current].name}” na „
              {ROLE_LABELS[role].name}”.
            </p>
            {own && role !== "admin" && (
              <p>Zmieniasz własną rolę. {OWN_LOSS[role]}</p>
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <SubmitButton
          type="button"
          busy={busy}
          aria-disabled={busy || same}
          aria-label={`Zapisz rolę: ${name}`}
          aria-describedby={noteId}
          onClick={once(() => {
            if (!same) onSave(role);
          })}
        >
          Zapisz rolę
        </SubmitButton>
        <SubmitButton
          type="button"
          variant="secondary"
          busy={false}
          aria-disabled={busy}
          onClick={once(onCancel)}
        >
          Anuluj
        </SubmitButton>
      </div>
    </div>
  );
}
