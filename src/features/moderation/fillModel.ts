import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { hasEnded, isEventType } from "../../../convex/lib/entryDates";
import {
  stageValidator,
  type DoubtReason,
  type SuggestedField,
} from "../../../convex/lib/enums";
import { fromWarsawInput, type DateBoundary } from "../../lib/dates";
import {
  applyDateOnlyRule,
  EMPTY_VALUES,
  isAllowedUrl,
  updateValues,
  type FieldErrors,
  type FieldName,
  type FormValues,
} from "./entryFormModel";

type RawItemFill = NonNullable<
  FunctionReturnType<typeof api.moderation.queries.getRawItem>
>["fill"];

export type FillResult = Pick<
  Extract<RawItemFill, { status: "filled" }>,
  "at" | "fields" | "doubts"
>;

/** The inputs behind each suggested field, in the order of the form. */
export const UNIT_FIELDS: Record<SuggestedField, readonly FieldName[]> = {
  type: ["type"],
  title: ["title"],
  summary: ["summary"],
  organizer: ["organizer"],
  location: ["location"],
  isOnline: ["isOnline"],
  url: ["url"],
  start: ["startDate", "startTime"],
  end: ["endDate", "endTime"],
  deadline: ["deadlineDate", "deadlineTime"],
  tags: ["tags"],
  stages: ["stages"],
  cost: ["cost"],
  amountText: ["amountText"],
  amountMaxPln: ["amountMaxPln"],
};

const UNITS = Object.keys(UNIT_FIELDS) as SuggestedField[];

type Doubt = { reason: DoubtReason; quote?: string };
type Mark = { doubt?: Doubt; confirmed?: boolean };
type Marks = Partial<Record<SuggestedField, Mark>>;

export type FormFill = {
  values: FormValues;
  /** The form as it opens, before the person or a result does anything. */
  blank: FormValues;
  /** Inputs the person typed in, emptied, confirmed or left half-typed. */
  touched: ReadonlySet<FieldName>;
  /** One for each value in the form that came from a result and was not edited since. */
  marks: Marks;
  takenAt: number | null;
  /** How many suggested fields the last taken result filled. */
  filledCount: number;
};

export type Note =
  | { kind: "ai" }
  | { kind: "doubt"; reason: DoubtReason; quote?: string }
  | { kind: "confirmed" }
  | { kind: "missing" }
  | { kind: "implied" };

export function newFill(ownUrl?: string): FormFill {
  const blank = { ...EMPTY_VALUES, url: isAllowedUrl(ownUrl) ? ownUrl : "" };
  return {
    values: blank,
    blank,
    touched: new Set(),
    marks: {},
    takenAt: null,
    filledCount: 0,
  };
}

const oneLine = (text: string = "") => text.replace(/\s*[\r\n]+\s*/g, " ");

// A date input shows a value it cannot read as empty, so such a value would be invisible.
function momentValues(
  moment: { date: string; time?: string } | undefined,
  boundary: DateBoundary,
) {
  const reads = (date: string, time: string) => {
    const parsed = fromWarsawInput({ date, time }, boundary);
    // The skipped spring hour stays: the form explains it on saving.
    return parsed.ok || parsed.reason === "nonexistent";
  };
  if (!moment || !reads(moment.date, "")) return { date: "", time: "" };
  const { date, time = "" } = moment;
  return { date, time: reads(date, time) ? time : "" };
}

/** A field with nothing to show is left as in an empty form. */
export function suggestedValues(fields: FillResult["fields"]): FormValues {
  const start = momentValues(fields.start, "start");
  const end = momentValues(fields.end, "end");
  const deadline = momentValues(fields.deadline, "end");
  return {
    ...EMPTY_VALUES,
    type: fields.type ?? "",
    title: oneLine(fields.title),
    summary: fields.summary ?? "",
    organizer: oneLine(fields.organizer),
    location: oneLine(fields.location),
    isOnline: fields.isOnline ?? false,
    url: isAllowedUrl(fields.url) ? fields.url : "",
    tags: oneLine(fields.tags?.join(", ")),
    stages: stageValidator.members
      .map((member) => member.value)
      .filter((stage) => fields.stages?.includes(stage)),
    cost: fields.cost ?? "",
    amountText: oneLine(fields.amountText),
    amountMaxPln: fields.amountMaxPln?.toString() ?? "",
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    deadlineDate: deadline.date,
    deadlineTime: deadline.time,
  };
}

/** By the same rule that refuses to publish. Without a type the dates count as an event's. */
export function datesHavePassed(values: FormValues, now: number) {
  const at = (date: string, time: string, boundary: DateBoundary) => {
    const parsed = fromWarsawInput({ date, time }, boundary);
    return parsed.ok ? parsed.timestamp : undefined;
  };
  return hasEnded(
    {
      type: values.type || "event",
      startsAt: at(values.startDate, values.startTime, "start"),
      endsAt: at(values.endDate, values.endTime, "end"),
      deadline: at(values.deadlineDate, values.deadlineTime, "end"),
    },
    now,
  );
}

function isBlank(values: FormValues, unit: SuggestedField) {
  return UNIT_FIELDS[unit].every((name) => {
    const value = values[name];
    // An empty list reads as "".
    return value === false || String(value) === "";
  });
}

export function isEmpty(values: FormValues, unit: SuggestedField) {
  // An end the date-only rule added gives way to a suggested one.
  return (unit === "end" && values.endImplied) || isBlank(values, unit);
}

export function isTouched({ touched }: FormFill, unit: SuggestedField) {
  return UNIT_FIELDS[unit].some((name) => touched.has(name));
}

function withTouched(form: FormFill, names: readonly string[]): FormFill {
  const added = (names as FieldName[]).filter(
    (name) => !form.touched.has(name),
  );
  if (added.length === 0) return form;
  return { ...form, touched: new Set([...form.touched, ...added]) };
}

// The words for a conflict speak of two dates the model gave, so one left alone cannot keep them.
function dropConflict(marks: Marks, unit: "start" | "end") {
  if (marks[unit]?.doubt?.reason === "conflict") {
    marks[unit] = { doubt: { reason: "unsure" } };
  }
}

/** `incomplete` holds the date inputs that are half-typed; their value reads as empty. */
export function fillableUnits(
  form: FormFill,
  { fields }: FillResult,
  incomplete: FieldErrors = {},
): SuggestedField[] {
  const current = withTouched(form, Object.keys(incomplete));
  const offered = suggestedValues(fields);
  return UNITS.filter(
    (unit) =>
      !isBlank(offered, unit) &&
      !isTouched(current, unit) &&
      isEmpty(current.values, unit),
  );
}

/** "Uzupełnij puste pola": only fields that are empty and were never changed. */
export function fillEmpty(
  form: FormFill,
  result: FillResult,
  incomplete: FieldErrors = {},
): FormFill {
  if (result.at === form.takenAt) return form;
  const current = withTouched(form, Object.keys(incomplete));
  const units = fillableUnits(current, result);
  const offered = suggestedValues(result.fields);

  let values: FormValues = { ...current.values };
  const marks = { ...current.marks };
  for (const unit of units) {
    Object.assign(
      values,
      Object.fromEntries(
        UNIT_FIELDS[unit].map((name) => [name, offered[name]]),
      ),
    );
    if (unit === "end") values.endImplied = false;
    const found = result.doubts.find((doubt) => doubt.field === unit);
    marks[unit] = found
      ? { doubt: { reason: found.reason, quote: found.quote } }
      : {};
  }
  if (!(units.includes("start") && units.includes("end"))) {
    if (units.includes("start")) dropConflict(marks, "start");
    if (units.includes("end")) dropConflict(marks, "end");
  }
  const movesEnd = units.some((unit) => unit === "type" || unit === "start");
  // The rule must not bring back an end the person emptied.
  if (movesEnd && !isTouched(current, "end")) {
    values = applyDateOnlyRule(values, incomplete);
  }

  return {
    ...current,
    values,
    marks,
    takenAt: result.at,
    filledCount: units.length,
  };
}

/**
 * For every result the screen sees, the first one included. It is taken only while the person
 * has changed nothing, and then it replaces what an earlier result put in. Returns the same
 * object when there is nothing to do.
 */
export function receiveResult(
  form: FormFill,
  result: FillResult,
  incomplete: FieldErrors = {},
): FormFill {
  if (result.at === form.takenAt) return form;
  const current = withTouched(form, Object.keys(incomplete));
  if (current.touched.size > 0) return current;
  return fillEmpty({ ...current, values: current.blank, marks: {} }, result);
}

/** Every change the person makes goes through here. */
export function editFill(
  form: FormFill,
  patch: Partial<FormValues>,
  incomplete: FieldErrors = {},
): FormFill {
  const names = Object.keys(patch) as FieldName[];
  const marks = { ...form.marks };
  const edited = UNITS.filter((unit) =>
    UNIT_FIELDS[unit].some((name) => names.includes(name)),
  );
  for (const unit of edited) delete marks[unit];
  if (edited.includes("start")) dropConflict(marks, "end");
  if (edited.includes("end")) dropConflict(marks, "start");
  return {
    ...withTouched(form, names),
    values: updateValues(form.values, patch, incomplete),
    marks,
  };
}

/** "Zgadza się": the value stays, and no later result may replace it. */
export function confirmDoubt(form: FormFill, unit: SuggestedField): FormFill {
  if (!form.marks[unit]?.doubt) return form;
  return {
    ...withTouched(form, UNIT_FIELDS[unit]),
    marks: { ...form.marks, [unit]: { confirmed: true } },
  };
}

function matters(unit: SuggestedField, { type, isOnline }: FormValues) {
  const isEvent = type !== "" && isEventType(type);
  switch (unit) {
    case "type":
    case "title":
    case "summary":
    case "organizer":
    case "url":
      return true;
    case "start":
      return isEvent;
    case "location":
      return isEvent && !isOnline;
    case "deadline":
      return type !== "" && !isEvent && type !== "news";
    default:
      return false;
  }
}

export function noteFor(form: FormFill, unit: SuggestedField): Note | null {
  const mark = form.marks[unit];
  if (mark?.confirmed) return { kind: "confirmed" };
  if (mark?.doubt) return { kind: "doubt", ...mark.doubt };
  if (mark) return { kind: "ai" };
  // Without a result the form stays as it is when filled by hand.
  if (form.takenAt === null) return null;
  if (unit === "end" && form.values.endImplied) return { kind: "implied" };
  // Whatever a taken result had a value for is filled, so what stays empty it did not have.
  const missing =
    !isTouched(form, unit) &&
    isEmpty(form.values, unit) &&
    matters(unit, form.values);
  return missing ? { kind: "missing" } : null;
}

function unitsNoted(form: FormFill, kind: Note["kind"]) {
  return UNITS.filter((unit) => noteFor(form, unit)?.kind === kind);
}

/** "Do sprawdzenia". */
export const unitsToCheck = (form: FormFill) => unitsNoted(form, "doubt");

/** "Do uzupełnienia". */
export const unitsToComplete = (form: FormFill) => unitsNoted(form, "missing");
