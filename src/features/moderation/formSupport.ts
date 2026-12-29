import { useEffect, type RefObject } from "react";
import { errorCodeOf } from "../../lib/errors";
import type { FieldErrors } from "./entryFormModel";

const CONFLICT_MESSAGE =
  "Ktoś zmienił ten wpis w międzyczasie. Skopiuj swoje zmiany i odśwież stronę.";
const FORBIDDEN_MESSAGE =
  "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.";
const GENERAL_MESSAGE = "Coś poszło nie tak. Spróbuj ponownie.";

export const WAITING_MESSAGE =
  "Brak połączenia. Zapis wciąż czeka i dokończy się po powrocie sieci. Nie zamykaj ani nie odświeżaj tej strony";

/** A new object after every failed attempt, so that focus moves again. */
export type Problem = { errors: FieldErrors; message?: string };

export function serverMessage(error: unknown) {
  const code = errorCodeOf(error);
  if (code === "conflict") return CONFLICT_MESSAGE;
  if (code === "forbidden") return FORBIDDEN_MESSAGE;
  return GENERAL_MESSAGE;
}

// A half-typed date has an empty value, so it would be saved as no date at all.
export function incompleteDates(form: HTMLElement): Record<string, string> {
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

export function useProblemFocus(
  problem: Problem,
  form: RefObject<HTMLFormElement | null>,
  message: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (problem.message) return message.current?.focus();
    if (Object.keys(problem.errors).length === 0) return;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [problem, form, message]);
}
