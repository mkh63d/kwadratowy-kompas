import { useLayoutEffect, useRef } from "react";
import type { SuggestedField } from "../../../convex/lib/enums";
import { Button } from "../../components/ui/Button";
import type { Note } from "./fillModel";

const QUIET = "text-muted rounded text-sm";
const LOUD = "text-fg font-bold border-l-4 border-fg pl-3 text-sm";

const DATE_UNITS: readonly SuggestedField[] = ["start", "end", "deadline"];

function noteText(note: Note, unit: SuggestedField, undated: boolean) {
  switch (note.kind) {
    case "ai":
      return "Z AI";
    case "confirmed":
      return "Sprawdzone";
    case "missing":
      return "AI nie znalazło tego w tekście.";
    case "implied":
      return "Dodane automatycznie: ten sam dzień co początek.";
  }
  const { reason, quote } = note;
  switch (reason) {
    case "unsure":
      return "Sprawdź: AI nie jest pewne.";
    case "year_added": {
      const quoted = quote ? `: „${quote}”` : "";
      const why = `Sprawdź rok, bo nie wynika wprost z tekstu${quoted}.`;
      return undated ? `${why} Nie znamy daty publikacji.` : why;
    }
    case "not_in_source": {
      const why = "Sprawdź: tekst nie potwierdza tego dosłownie.";
      if (!quote || !DATE_UNITS.includes(unit)) return why;
      return `${why} AI wskazało: „${quote}”.`;
    }
    case "shortened":
      return "Sprawdź: tekst był za długi i został skrócony.";
    case "conflict":
      return "Sprawdź obie daty: AI podało koniec przed początkiem.";
  }
}

/** Only the text carries `id`, so the button is no part of the field's description. */
export function FieldNote({
  id,
  note,
  unit,
  label,
  undated,
  onConfirm,
}: {
  id: string;
  note: Note;
  unit: SuggestedField;
  label: string;
  /** The item has no publication date. */
  undated: boolean;
  onConfirm: () => void;
}) {
  const text = useRef<HTMLParagraphElement>(null);
  const clicked = useRef(false);
  const loud = note.kind === "doubt" || note.kind === "missing";

  // The button is gone by now. The input would open the keyboard on a phone.
  useLayoutEffect(() => {
    if (!clicked.current || note.kind !== "confirmed") return;
    clicked.current = false;
    text.current!.focus();
  }, [note.kind]);

  return (
    <div className="space-y-2">
      <p
        ref={text}
        id={id}
        data-note
        // Focusable from code only.
        tabIndex={-1}
        className={`wrap-anywhere ${loud ? LOUD : QUIET}`}
      >
        {noteText(note, unit, undated)}
      </p>
      {note.kind === "doubt" && (
        <Button
          variant="secondary"
          aria-label={`Zgadza się: ${label}`}
          onClick={() => {
            clicked.current = true;
            onConfirm();
          }}
        >
          Zgadza się
        </Button>
      )}
    </div>
  );
}
