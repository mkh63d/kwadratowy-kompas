import { useEffect, useId, useRef } from "react";
import { hasRole } from "../../app/roleRank";
import { SubmitButton } from "../account/SubmitButton";
import { once } from "../moderation/once";
import { accountName, type Account } from "./account";

export function SessionsPanel({
  account,
  own,
  busy,
  failure,
  onConfirm,
  onCancel,
}: {
  account: Account;
  own: boolean;
  busy: boolean;
  failure: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const name = accountName(account);
  const warningId = useId();
  const buttons = useRef<HTMLDivElement>(null);

  // The harmless button gets the focus.
  useEffect(() => {
    buttons.current?.querySelector("button")?.focus();
  }, []);

  return (
    <div className="space-y-4">
      <div id={warningId} className="space-y-2 text-sm">
        <p className="font-medium">
          {own
            ? "Wylogujesz się na wszystkich urządzeniach, także na tym."
            : `Konto ${name} zostanie wylogowane na wszystkich urządzeniach.`}
        </p>
        <p>
          Otwarta strona może działać jeszcze do godziny.
          {hasRole(account.role, "moderator") &&
            (own
              ? " Nie obniżaj najpierw swojej roli, bo zamknie to ten ekran: zacznij od sesji."
              : " Jeśli chcesz od razu odebrać dostęp do panelu, najpierw obniż rolę.")}
        </p>
      </div>
      <div role="status" className="text-sm">
        {failure && <p className="error-text">{failure}</p>}
      </div>
      <div ref={buttons} className="flex flex-wrap gap-2">
        <SubmitButton
          type="button"
          variant="secondary"
          busy={false}
          aria-disabled={busy}
          onClick={once(onCancel)}
        >
          Anuluj
        </SubmitButton>
        <SubmitButton
          type="button"
          variant="danger"
          busy={busy}
          aria-label={`Tak, zakończ sesje: ${name}`}
          aria-describedby={warningId}
          onClick={once(onConfirm)}
        >
          Tak, zakończ sesje
        </SubmitButton>
      </div>
    </div>
  );
}
