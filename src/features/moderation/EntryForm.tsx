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
  type SuggestedField,
} from "../../../convex/lib/enums";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Textarea } from "../../components/ui/Textarea";
import { CHOICE_CLASS, CHOICE_LABEL_CLASS } from "./choiceClass";
import {
  showsMissingStartHint,
  type FieldErrors,
  type FieldName,
  type FormValues,
} from "./entryFormModel";
import { FieldNote } from "./FieldNote";
import { noteFor, type FormFill } from "./fillModel";
import { KeepsFocus } from "./KeepsFocus";
import { TYPE_LABELS } from "../entries/labels";
import { COST_LABELS, STAGE_LABELS, UNIT_LABELS } from "./labels";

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
  "aria-describedby": noteId,
  ...props
}: ComponentProps<"input"> & { label: string; error?: string }) {
  const errorId = useId();
  const describedBy = [error && errorId, noteId].filter(Boolean).join(" ");
  return (
    <div className="space-y-2">
      <label className={`items-center ${CHOICE_LABEL_CLASS}`}>
        <input
          type="checkbox"
          className={CHOICE_CLASS}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...props}
        />
        {label}
      </label>
      {error && (
        <p id={errorId} className="error-text text-sm">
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
  marks,
}: {
  values: FormValues;
  errors: FieldErrors;
  onChange: (patch: Partial<FormValues>) => void;
  sponsoring: boolean;
  noCrosspostLocked: boolean;
  disabled: boolean;
  /** What a result put in the form. An existing entry has none. */
  marks?: {
    form: FormFill;
    undated: boolean;
    onConfirm: (unit: SuggestedField) => void;
  };
}) {
  const id = useId();
  const noteId = (unit: SuggestedField) =>
    marks && noteFor(marks.form, unit) ? `${id}-${unit}` : undefined;
  function note(unit: SuggestedField) {
    const shown = marks && noteFor(marks.form, unit);
    if (!shown) return null;
    return (
      <FieldNote
        id={`${id}-${unit}`}
        note={shown}
        unit={unit}
        label={UNIT_LABELS[unit]}
        undated={marks.undated}
        onConfirm={() => marks.onConfirm(unit)}
      />
    );
  }
  // The wrapper stays without a note: a field moved into it would be remounted.
  const noted = (unit: SuggestedField, field: ReactNode) => (
    <div data-unit={unit} className="space-y-2">
      {field}
      {note(unit)}
    </div>
  );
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
  const text = (
    name: TextName & SuggestedField,
    hint?: string,
    props?: ComponentProps<typeof Input>,
  ) =>
    noted(
      name,
      <Field label={UNIT_LABELS[name]} hint={hint} error={errors[name]}>
        <Input {...props} {...bind(name)} aria-describedby={noteId(name)} />
      </Field>,
    );
  const moment = (
    name: "start" | "end" | "deadline",
    timeLabel: string,
    hint?: ReactNode,
  ) =>
    noted(
      name,
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={UNIT_LABELS[name]}
          hint={hint}
          error={errors[`${name}Date`]}
        >
          <Input
            type="date"
            {...bind(`${name}Date`)}
            aria-describedby={noteId(name)}
          />
        </Field>
        <Field label={timeLabel} error={errors[`${name}Time`]}>
          <Input
            type="time"
            {...bind(`${name}Time`)}
            aria-describedby={noteId(name)}
          />
        </Field>
      </div>,
    );

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      {noted(
        "type",
        <Field label={UNIT_LABELS.type} error={errors.type}>
          <Select
            name="type"
            value={values.type}
            aria-describedby={noteId("type")}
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
        </Field>,
      )}
      {text("title")}
      {noted(
        "summary",
        <Field label={UNIT_LABELS.summary} error={errors.summary}>
          <Textarea
            rows={3}
            {...bind("summary")}
            aria-describedby={noteId("summary")}
          />
        </Field>,
      )}
      <Field label="Treść" hint={PERSONAL_DATA_HINT} error={errors.body}>
        <Textarea rows={8} {...bind("body")} />
      </Field>
      {text("organizer")}
      {text("location")}
      {noted(
        "isOnline",
        <Checkbox
          label={UNIT_LABELS.isOnline}
          name="isOnline"
          aria-describedby={noteId("isOnline")}
          checked={values.isOnline}
          onChange={(event) => onChange({ isOnline: event.target.checked })}
        />,
      )}
      {text("url", undefined, { type: "url" })}

      {moment("start", "Godzina rozpoczęcia")}
      {moment("end", "Godzina zakończenia")}
      {moment(
        "deadline",
        "Godzina terminu",
        showsMissingStartHint(values) ? MISSING_START_HINT : undefined,
      )}

      {text("tags", "Oddziel przecinkami.")}
      <fieldset
        data-unit="stages"
        aria-describedby={noteId("stages")}
        className="space-y-2"
      >
        <legend className="text-sm font-medium">{UNIT_LABELS.stages}</legend>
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
        {note("stages")}
      </fieldset>
      {noted(
        "cost",
        <Field label={UNIT_LABELS.cost}>
          <Select
            name="cost"
            value={values.cost}
            aria-describedby={noteId("cost")}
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
        </Field>,
      )}
      {text("amountText")}
      {text("amountMaxPln", undefined, {
        ref: amount,
        inputMode: "numeric",
      })}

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
