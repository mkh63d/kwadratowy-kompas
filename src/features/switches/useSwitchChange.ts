import { useConvexConnectionState, useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { errorCodeOf } from "../../lib/errors";
import { useSubmit } from "../account/useSubmit";
import { backlogScope, type BacklogMode, type SwitchState } from "./model";

export const WAITING_MESSAGE =
  "Brak połączenia. Zmiana wciąż czeka i dokończy się po powrocie sieci. Nie zamykaj ani nie odświeżaj tej strony.";
const MOVED_MESSAGE = "Ktoś zmienił ten przełącznik w międzyczasie.";

function messageFor(error: unknown, key: string) {
  switch (errorCodeOf(error)) {
    case "conflict":
      return backlogScope(key)
        ? "Pojawiły się czekające pozycje. Wybierz, co z nimi zrobić."
        : "Coś poszło nie tak. Spróbuj ponownie.";
    case "invalid":
      return "Serwer nie przyjął tej zmiany. Odśwież stronę i spróbuj ponownie.";
    case "forbidden":
      return "Nie masz uprawnień do tej strony. Potrzebna rola: administrator.";
    case "unauthenticated":
      return "Twoja sesja wygasła. Zaloguj się ponownie.";
    default:
      return "Coś poszło nie tak. Spróbuj ponownie.";
  }
}

export type Change = { key: string; target: boolean };
type Done = { text: string; about?: Change };

/** One change at a time: the state shown is always the one the server sends. */
export function useSwitchChange(switches: SwitchState[]) {
  const set = useMutation(api.switches.mutations.set);
  const [change, setChange] = useState<Change | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, submit } = useSubmit();
  const { isWebSocketConnected } = useConvexConnectionState();

  // While our own request is out, the new state is most likely our own doing.
  if (change && !busy) {
    const current = switches.find((row) => row.key === change.key);
    if (!current || current.enabled === change.target) {
      setChange(null);
      setError(null);
      setDone({ text: MOVED_MESSAGE });
    }
  }

  // Convex updates the queries before the mutation resolves, so a difference is a later change.
  if (done?.about && !busy) {
    const { key, target } = done.about;
    if (switches.find((row) => row.key === key)?.enabled !== target) {
      setDone(null);
    }
  }

  function close() {
    if (busy) return;
    setChange(null);
    setError(null);
  }

  return {
    change,
    busy,
    error,
    done: done?.text ?? null,
    waiting: busy && !isWebSocketConnected,
    close,
    toggle(key: string, target: boolean) {
      if (busy) return;
      if (change?.key === key) return close();
      setDone(null);
      setError(null);
      setChange({ key, target });
    },
    confirm(name: string, reason: string, backlog?: BacklogMode) {
      if (!change) return;
      const { key, target } = change;
      void submit(
        () => {
          setError(null);
          setDone(null);
          return set({
            key,
            enabled: target,
            reason: reason.trim() || undefined,
            backlog,
          });
        },
        () => {
          setChange(null);
          setDone({
            text: `${target ? "Włączono" : "Wyłączono"}: ${name}.`,
            about: { key, target },
          });
        },
        (failure) => setError(messageFor(failure, key)),
      );
    },
  };
}

export type SwitchChange = ReturnType<typeof useSwitchChange>;
