import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Card } from "../../components/ui/Card";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { formatDateTime, fromWarsawInput } from "../../lib/dates";
import { SubmitButton } from "../account/SubmitButton";
import { useNow } from "../entries/useNow";
import {
  BAD_DATE_MESSAGE,
  NONEXISTENT_MESSAGE,
  PAST_FEATURE_MESSAGE,
} from "./entryFormModel";
import { incompleteDates } from "./formSupport";
import { once } from "./once";

type Errors = { featuredDate?: string; featuredTime?: string };

function readUntil(
  date: string,
  time: string,
): { until: number } | { errors: Errors } {
  if (!date) return { errors: { featuredDate: "Podaj datę." } };
  const parsed = fromWarsawInput({ date, time }, "end");
  if (!parsed.ok) {
    return {
      errors:
        parsed.reason === "nonexistent"
          ? { featuredTime: NONEXISTENT_MESSAGE }
          : { featuredDate: BAD_DATE_MESSAGE },
    };
  }
  if (parsed.timestamp <= Date.now()) {
    return { errors: { featuredDate: PAST_FEATURE_MESSAGE } };
  }
  return { until: parsed.timestamp };
}

/** Ending, expiry or another person removes this button; the focus must not go with it. */
function EndButton({
  onRemovedWithFocus,
  ...props
}: Omit<Parameters<typeof SubmitButton>[0], "children"> & {
  onRemovedWithFocus: () => void;
}) {
  const box = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const own = box.current!;
    return () => {
      if (own.contains(document.activeElement)) onRemovedWithFocus();
    };
  }, [onRemovedWithFocus]);

  return (
    <span ref={box}>
      <SubmitButton {...props}>Zakończ wyróżnienie</SubmitButton>
    </span>
  );
}

export function FeatureEntry({
  featuredUntil,
  busy,
  blockedBy,
  onFeature,
  onEnd,
}: {
  featuredUntil?: number;
  busy: boolean;
  /** The id of the note that says why the actions are off. */
  blockedBy?: string;
  onFeature: (until: number) => void;
  onEnd: () => void;
}) {
  const now = useNow();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const fields = useRef<HTMLDivElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const off = busy || blockedBy !== undefined;
  const active = featuredUntil !== undefined && featuredUntil > now;
  const focusFirstButton = useCallback(() => {
    buttons.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);

  function feature() {
    if (off) return;
    const incomplete: Errors = incompleteDates(fields.current!);
    const read =
      Object.keys(incomplete).length > 0
        ? { errors: incomplete }
        : readUntil(date, time);
    if ("until" in read) {
      setErrors({});
      return onFeature(read.until);
    }
    setErrors(read.errors);
    const bad = read.errors.featuredDate ? "featuredDate" : "featuredTime";
    fields.current!.querySelector<HTMLInputElement>(`[name=${bad}]`)!.focus();
  }

  const input = (set: (value: string) => void) => ({
    disabled: busy,
    onChange: (event: { target: { value: string } }) => {
      set(event.target.value);
      setErrors({});
    },
  });

  return (
    <section aria-label="Wyróżnienie">
      <Card className="space-y-4">
        <h2 className="text-base font-semibold">Wyróżnienie</h2>
        <p className="text-sm">
          {active ? (
            <>
              Wyróżniony do{" "}
              <time dateTime={new Date(featuredUntil).toISOString()}>
                {formatDateTime(featuredUntil, "end")}
              </time>
              .
            </>
          ) : (
            "Ten wpis nie jest teraz wyróżniony."
          )}
        </p>
        <div ref={fields} className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Wyróżnij do dnia" error={errors.featuredDate}>
            <Input
              type="date"
              name="featuredDate"
              value={date}
              {...input(setDate)}
            />
          </Field>
          <Field
            label="Godzina końca wyróżnienia"
            hint="Puste pole oznacza koniec dnia."
            error={errors.featuredTime}
          >
            <Input
              type="time"
              name="featuredTime"
              value={time}
              {...input(setTime)}
            />
          </Field>
        </div>
        <div ref={buttons} className="flex flex-wrap gap-2">
          <SubmitButton
            type="button"
            variant="secondary"
            busy={busy}
            aria-disabled={off}
            aria-describedby={blockedBy}
            onClick={(event) => {
              if (event.detail <= 1) feature();
            }}
          >
            {active ? "Zmień termin wyróżnienia" : "Wyróżnij"}
          </SubmitButton>
          {active && (
            <EndButton
              onRemovedWithFocus={focusFirstButton}
              type="button"
              variant="secondary"
              busy={busy}
              aria-disabled={off}
              aria-describedby={blockedBy}
              onClick={once(() => {
                if (!off) onEnd();
              })}
            />
          )}
        </div>
      </Card>
    </section>
  );
}
