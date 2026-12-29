import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Role } from "../../../convex/lib/enums";
import { errorCodeOf } from "../../lib/errors";
import { useSubmit } from "../account/useSubmit";
import { accountName, ROLE_LABELS, type Account } from "./account";

// The most sessions one call ends; a full batch means there may be more.
const SESSIONS_PER_CALL = 1000;

const GENERAL = "Coś poszło nie tak. Spróbuj ponownie.";

function messageFor(error: unknown, fallback: string) {
  const code = errorCodeOf(error);
  if (code === "forbidden") {
    return "Nie masz uprawnień do tej strony. Potrzebna rola: administrator.";
  }
  if (code === "not_found") return "Tego konta już nie ma.";
  return fallback;
}

// The server sends one code for both refusals; the roles say which one it was.
function refusal({ role, emailConfirmed }: Account, to: Role) {
  if (!emailConfirmed && (to === "admin" || role === "user")) {
    return "Wyższą rolę nadasz, gdy ta osoba potwierdzi swój e-mail.";
  }
  if (role === "admin") {
    return "To jedyny administrator. Najpierw nadaj tę rolę komuś innemu.";
  }
  return "Ktoś zmienił to konto w międzyczasie. Sprawdź rolę i spróbuj ponownie.";
}

export function useAccountActions() {
  const setRole = useMutation(api.accounts.mutations.setRole);
  const endSessions = useMutation(api.accounts.mutations.endSessions);
  const { signOut } = useAuthActions();
  const { busy, submit } = useSubmit();
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  function reset() {
    setDone(null);
    setFailure(null);
  }

  function changeRole(account: Account, role: Role, saved: () => void) {
    if (busy) return;
    reset();
    void submit(
      () => setRole({ userId: account.userId, role }),
      () => {
        setDone(
          `Zapisano rolę: ${ROLE_LABELS[role].name}. Konto: ${accountName(account)}.`,
        );
        saved();
      },
      (error) =>
        setFailure(
          errorCodeOf(error) === "conflict"
            ? refusal(account, role)
            : messageFor(error, GENERAL),
        ),
    );
  }

  function endAll(account: Account, own: boolean, ended: () => void) {
    if (busy) return;
    reset();
    void submit(
      async () => {
        const { userId } = account;
        let count: number;
        do {
          ({ ended: count } = await endSessions({ userId }));
        } while (count >= SESSIONS_PER_CALL);
        // Inside the call: it has to happen even if the screen is gone by now.
        if (own) await signOut();
      },
      () => {
        setDone(`Zakończono sesje. Konto: ${accountName(account)}.`);
        ended();
      },
      (error) =>
        setFailure(
          messageFor(
            error,
            "Nie udało się zakończyć wszystkich sesji. Spróbuj ponownie.",
          ),
        ),
    );
  }

  return { busy, done, failure, reset, changeRole, endAll };
}
