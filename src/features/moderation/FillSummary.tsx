import { useCallback, useId, useRef, type RefObject } from "react";
import type { SuggestedField } from "../../../convex/lib/enums";
import { Button } from "../../components/ui/Button";
import { SubmitButton } from "../account/SubmitButton";
import {
  datesHavePassed,
  UNIT_FIELDS,
  unitsToCheck,
  unitsToComplete,
  type FormFill,
} from "./fillModel";
import { KeepsFocus } from "./KeepsFocus";
import { KeepsPlace } from "./KeepsPlace";
import { AI_OFF, UNIT_LABELS } from "./labels";
import type { RawItemDetails } from "./RawItem";

const FAILURES: Record<string, string> = {
  timeout: "model nie odpowiada",
  unavailable: "model nie odpowiada",
  rate_limited: "model nie odpowiada",
  bad_response: "odpowiedź była nieczytelna",
  auth: "błąd ustawień, daj znać administratorowi",
  config: "błąd ustawień, daj znać administratorowi",
  daily_limit: "wykorzystano dzienny limit",
};

function sentences(
  { fill, canFill }: RawItemDetails,
  form: FormFill,
  open: boolean,
  now: number,
) {
  const said: string[] = [];
  switch (fill.status) {
    case "waiting":
      said.push(
        "Pozycja czeka, aż AI ją przeczyta. Możesz już wypełniać formularz.",
      );
      break;
    case "running":
      said.push(
        "AI czyta tekst. Możesz już wypełniać formularz: tego, co wpiszesz, nie zmienimy.",
      );
      break;
    case "off":
      said.push(AI_OFF);
      break;
    case "failed": {
      const why = FAILURES[fill.errorCode] ?? "praca została przerwana";
      const retry = canFill ? " albo spróbuj ponownie" : "";
      said.push(
        `AI nie wypełniło formularza: ${why}. Wypełnij go ręcznie${retry}.`,
      );
      break;
    }
    case "filled":
      if (form.takenAt !== fill.at) {
        if (open) said.push("AI skończyło czytać tekst.");
      } else if (form.filledCount === 0) {
        said.push("AI nie dodało żadnego pola. Wypełnij formularz ręcznie.");
      } else {
        said.push(
          `AI wypełniło pola: ${form.filledCount}. Porównaj je z tekstem źródła.`,
        );
      }
      if (fill.unsureRelevant) {
        said.push("AI nie jest pewne, czy ta pozycja pasuje do Kompasu.");
      }
      if (fill.test) {
        said.push("To dane testowe, a nie odczyt z tekstu. Nie publikuj ich.");
      }
  }
  if (form.takenAt !== null && datesHavePassed(form.values, now)) {
    said.push("Daty tej pozycji już minęły.");
  }
  return said;
}

function askLabel({ fill, canFill }: RawItemDetails) {
  if (!canFill) return;
  if (fill.status === "failed") return "Spróbuj ponownie";
  const offers =
    fill.status === "waiting" ||
    fill.status === "none" ||
    (fill.status === "filled" && fill.test);
  if (offers) return "Wypełnij przez AI";
}

/** What the model did with the item, and what is left to look at. */
export function FillSummary({
  formRef,
  item,
  form,
  open,
  used,
  now,
  saving,
  asking,
  offline,
  refusal,
  onAsk,
  onFillEmpty,
}: {
  formRef: RefObject<HTMLFormElement | null>;
  item: RawItemDetails;
  form: FormFill;
  /** Nobody has used the item yet. */
  open: boolean;
  /** Someone else used the item: there is nothing left to help with. */
  used: boolean;
  now: number;
  saving: boolean;
  asking: boolean;
  /** The request to the model waits for the connection. */
  offline: boolean;
  refusal?: string;
  onAsk: () => void;
  onFillEmpty: () => void;
}) {
  const id = useId();
  const status = useRef<HTMLDivElement>(null);
  const focusStatus = useCallback(() => status.current?.focus(), []);
  const ask = used ? undefined : askLabel(item);
  const fillable =
    open && item.fill.status === "filled" && item.fill.at !== form.takenAt;
  const said = used ? [] : sentences(item, form, open, now);
  if (offline && !used) {
    said.push("Nie ma połączenia z serwerem. Zapytamy AI, gdy wróci.");
  }

  function goTo(unit: SuggestedField) {
    const input = formRef.current!.querySelector<HTMLElement>(
      `[name="${UNIT_FIELDS[unit][0]}"]`,
    )!;
    // The note under the field comes into view with it.
    input.closest("[data-unit]")!.scrollIntoView?.({ block: "nearest" });
    input.focus();
  }

  const list = (key: string, heading: string, units: SuggestedField[]) =>
    units.length > 0 && (
      <section aria-labelledby={`${id}-${key}`} className="space-y-2">
        <h2 id={`${id}-${key}`} className="text-base font-semibold">
          {heading}
        </h2>
        <ul className="flex flex-wrap gap-2">
          {units.map((unit) => (
            <li key={unit} className="max-w-full">
              <KeepsFocus onRemovedWithFocus={focusStatus}>
                <Button variant="secondary" onClick={() => goTo(unit)}>
                  {UNIT_LABELS[unit]}
                </Button>
              </KeepsFocus>
            </li>
          ))}
        </ul>
      </section>
    );

  // The browser's scroll anchoring would follow a list button that moves up a row.
  return (
    <KeepsPlace
      form={formRef}
      className="space-y-2 [overflow-anchor:none] not-has-[p,button]:mb-0"
    >
      {/* Mounted while empty: screen readers often skip a region that appears with its text. */}
      <div
        ref={status}
        role="status"
        tabIndex={-1}
        className="space-y-2 rounded text-sm wrap-anywhere empty:mb-0"
      >
        {said.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
        {refusal && !used && <p className="error-text">{refusal}</p>}
      </div>
      {(fillable || ask) && (
        <div className="flex flex-wrap gap-2">
          {fillable && (
            <KeepsFocus key="fill" onRemovedWithFocus={focusStatus}>
              <Button
                variant="secondary"
                aria-disabled={saving}
                onClick={onFillEmpty}
              >
                Uzupełnij puste pola
              </Button>
            </KeepsFocus>
          )}
          {ask && (
            <KeepsFocus key={ask} onRemovedWithFocus={focusStatus}>
              <SubmitButton
                type="button"
                variant="secondary"
                busy={asking}
                aria-disabled={asking || saving}
                onClick={onAsk}
              >
                {ask}
              </SubmitButton>
            </KeepsFocus>
          )}
        </div>
      )}
      {list("check", "Do sprawdzenia", used ? [] : unitsToCheck(form))}
      {list("complete", "Do uzupełnienia", used ? [] : unitsToComplete(form))}
    </KeepsPlace>
  );
}
