import {
  useCallback,
  useId,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  costValidator,
  entryTypeValidator,
  stageValidator,
  type Cost,
  type EntryType,
} from "../../../convex/lib/enums";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Textarea } from "../../components/ui/Textarea";
import {
  showsMissingStartHint,
  type FieldErrors,
  type FieldName,
  type FormValues,
} from "./entryFormModel";
import { KeepsFocus } from "./KeepsFocus";
import { TYPE_LABELS } from "../entries/labels";
import { COST_LABELS, STAGE_LABELS } from "./labels";

const PERSONAL_DATA_HINT =
  "Nie przepisuj prywatnych telefonów ani adresów. Kontakt do organizatora jest w porządku.";
const MISSING_START_HINT =
  "Bez daty rozpoczęcia wydarzenie zniknie z listy po terminie zapisów.";

type TextName = {
  [Name in FieldName]: FormValues[Name] extends string ? Name : never;
}[FieldName];

function Checkbox({
  label,
  error,
  ...props
}: ComponentProps<"input"> & { label: string; error?: string }) {
  const errorId = useId();
  return (
    <div className="space-y-2">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...props}
        />
        {label}
      </label>
      {error && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** Controlled, without buttons of its own: each page decides what can be done. */
export function EntryForm({
  values,
  errors,
  onChange,
  sponsoring,
  noCrosspostLocked,
  disabled,
}: {
  values: FormValues;
  errors: FieldErrors;
  onChange: (patch: Partial<FormValues>) => void;
  sponsoring: boolean;
  noCrosspostLocked: boolean;
  disabled: boolean;
}) {
  // Unticking removes the sponsored box while sponsoring is off.
  const amount = useRef<HTMLInputElement>(null);
  const focusAmount = useCallback(() => amount.current?.focus(), []);

  function bind(name: TextName) {
    return {
      name,
      value: values[name],
      onChange: (event: { target: { value: string } }) =>
        onChange({ [name]: event.target.value }),
    };
  }
  const text = (name: TextName, label: string, hint?: string) => (
    <Field label={label} hint={hint} error={errors[name]}>
      <Input {...bind(name)} />
    </Field>
  );
  const moment = (
    name: "start" | "end" | "deadline",
    dateLabel: string,
    timeLabel: string,
    hint?: ReactNode,
  ) => (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Field label={dateLabel} hint={hint} error={errors[`${name}Date`]}>
        <Input type="date" {...bind(`${name}Date`)} />
      </Field>
      <Field label={timeLabel} error={errors[`${name}Time`]}>
        <Input type="time" {...bind(`${name}Time`)} />
      </Field>
    </div>
  );

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <Field label="Rodzaj" error={errors.type}>
        <Select
          name="type"
          value={values.type}
          onChange={(event) =>
            onChange({ type: event.target.value as EntryType | "" })
          }
        >
          <option value="">Wybierz…</option>
          {entryTypeValidator.members.map(({ value }) => (
            <option key={value} value={value}>
              {TYPE_LABELS[value]}
            </option>
          ))}
        </Select>
      </Field>
      {text("title", "Tytuł")}
      <Field label="Streszczenie" error={errors.summary}>
        <Textarea rows={3} {...bind("summary")} />
      </Field>
      <Field label="Treść" hint={PERSONAL_DATA_HINT} error={errors.body}>
        <Textarea rows={8} {...bind("body")} />
      </Field>
      {text("organizer", "Organizator")}
      {text("location", "Miejsce")}
      <Checkbox
        label="Online"
        name="isOnline"
        checked={values.isOnline}
        onChange={(event) => onChange({ isOnline: event.target.checked })}
      />
      <Field label="Link do strony organizatora" error={errors.url}>
        <Input type="url" {...bind("url")} />
      </Field>

      {moment("start", "Data rozpoczęcia", "Godzina rozpoczęcia")}
      {moment("end", "Data zakończenia", "Godzina zakończenia")}
      {moment(
        "deadline",
        "Termin zapisów lub zgłoszeń",
        "Godzina terminu",
        showsMissingStartHint(values) ? MISSING_START_HINT : undefined,
      )}

      {text("tags", "Tagi", "Oddziel przecinkami.")}
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Etap projektu</legend>
        {stageValidator.members.map(({ value }) => (
          <Checkbox
            key={value}
            label={STAGE_LABELS[value]}
            name="stages"
            checked={values.stages.includes(value)}
            onChange={(event) =>
              onChange({
                stages: stageValidator.members
                  .map((member) => member.value)
                  .filter((stage) =>
                    stage === value
                      ? event.target.checked
                      : values.stages.includes(stage),
                  ),
              })
            }
          />
        ))}
      </fieldset>
      <Field label="Koszt udziału">
        <Select
          name="cost"
          value={values.cost}
          onChange={(event) =>
            onChange({ cost: event.target.value as Cost | "" })
          }
        >
          <option value="">Nie podano</option>
          {costValidator.members.map(({ value }) => (
            <option key={value} value={value}>
              {COST_LABELS[value]}
            </option>
          ))}
        </Select>
      </Field>
      {text("amountText", "Kwota (opis)")}
      <Field label="Maksymalna kwota w złotych" error={errors.amountMaxPln}>
        <Input ref={amount} inputMode="numeric" {...bind("amountMaxPln")} />
      </Field>

      {(sponsoring || values.sponsored) && (
        <KeepsFocus onRemovedWithFocus={focusAmount}>
          <Checkbox
            label="Sponsorowane"
            error={errors.sponsored}
            name="sponsored"
            checked={values.sponsored}
            onChange={(event) => onChange({ sponsored: event.target.checked })}
          />
        </KeepsFocus>
      )}
      <Checkbox
        label="Nie przekazuj dalej na inne serwery Discord"
        name="noCrosspost"
        checked={noCrosspostLocked || values.noCrosspost}
        disabled={noCrosspostLocked}
        onChange={(event) => onChange({ noCrosspost: event.target.checked })}
      />
    </fieldset>
  );
}
