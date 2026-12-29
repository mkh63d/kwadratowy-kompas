import { ENTRY_LIMITS, EntryFields } from "../../../convex/moderation/contract";
import { isEventType } from "../../../convex/lib/entryDates";
import type { Cost, EntryType, Stage } from "../../../convex/lib/enums";
import {
  fromWarsawInput,
  impliedEventEnd,
  toWarsawInput,
  type DateBoundary,
} from "../../lib/dates";

/** What the person typed. Dates stay strings, so that "unchanged" means "not retyped". */
export type FormValues = {
  type: EntryType | "";
  title: string;
  summary: string;
  body: string;
  organizer: string;
  location: string;
  isOnline: boolean;
  url: string;
  tags: string;
  stages: Stage[];
  amountText: string;
  amountMaxPln: string;
  cost: Cost | "";
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  deadlineDate: string;
  deadlineTime: string;
  sponsored: boolean;
  noCrosspost: boolean;
  /** The end was filled in by the date-only rule, so it follows the start. */
  endImplied: boolean;
};

export type FieldName = Exclude<keyof FormValues, "endImplied">;
export type FieldErrors = Partial<Record<FieldName, string>>;

export const EMPTY_VALUES: FormValues = {
  type: "",
  title: "",
  summary: "",
  body: "",
  organizer: "",
  location: "",
  isOnline: false,
  url: "",
  tags: "",
  stages: [],
  amountText: "",
  amountMaxPln: "",
  cost: "",
  startDate: "",
  startTime: "",
  endDate: "",
  endTime: "",
  deadlineDate: "",
  deadlineTime: "",
  sponsored: false,
  noCrosspost: false,
  endImplied: false,
};

export const ENDED_MESSAGE =
  "Daty tego wpisu już minęły. Popraw je, żeby opublikować.";
export const NONEXISTENT_MESSAGE =
  "Ta godzina nie istnieje: tej nocy zegary przechodzą na czas letni. Wybierz inną.";
export const BAD_DATE_MESSAGE = "Podaj poprawną datę z lat 2000–2100.";
export const PAST_FEATURE_MESSAGE = "Podaj termin z przyszłości.";
const SIGNUP_AFTER_START_MESSAGE =
  "Zapisy kończą się po rozpoczęciu wydarzenia. Podaj godzinę końca zapisów albo koniec wydarzenia.";

/** A link may be shown or prefilled only if the server would accept it. */
export function isAllowedUrl(url: string | undefined): url is string {
  return url !== undefined && EntryFields.shape.url.safeParse(url).success;
}

/** `incomplete` holds the date inputs that are half-typed; their value reads as empty. */
export function applyDateOnlyRule(
  values: FormValues,
  incomplete: FieldErrors = {},
): FormValues {
  // Filling in the end would replace what is being typed there.
  if (incomplete.endDate || incomplete.endTime) return values;
  const own: FormValues = values.endImplied
    ? { ...values, endDate: "", endTime: "", endImplied: false }
    : values;
  if (own.type === "" || !isEventType(own.type)) return own;
  if (own.endDate || own.endTime) return own;
  const start = fromWarsawInput(
    { date: own.startDate, time: own.startTime },
    "start",
  );
  if (!start.ok) return own;
  const end = impliedEventEnd(start.timestamp);
  if (end === undefined) return own;
  return {
    ...own,
    endDate: toWarsawInput(end, "end").date,
    endImplied: true,
  };
}

export function updateValues(
  previous: FormValues,
  patch: Partial<FormValues>,
  incomplete: FieldErrors = {},
): FormValues {
  const next = { ...previous, ...patch };
  if ("endDate" in patch || "endTime" in patch) {
    return { ...next, endImplied: false };
  }
  const movesStart =
    "type" in patch || "startDate" in patch || "startTime" in patch;
  return movesStart ? applyDateOnlyRule(next, incomplete) : next;
}

export function changedFields(
  initial: FormValues,
  current: FormValues,
): FieldName[] {
  return (Object.keys(EMPTY_VALUES) as (keyof FormValues)[]).filter(
    (name): name is FieldName =>
      name !== "endImplied" && String(initial[name]) !== String(current[name]),
  );
}

export function showsMissingStartHint({
  type,
  startDate,
  endDate,
  endTime,
  deadlineDate,
}: FormValues) {
  if (type === "" || !isEventType(type)) return false;
  return !startDate && !endDate && !endTime && !!deadlineDate;
}

/** The date that decides when the entry ends, for a message about it. */
export function endingField({
  type,
  startDate,
  endDate,
  deadlineDate,
}: FormValues): FieldName {
  if (type !== "" && !isEventType(type)) {
    return deadlineDate ? "deadlineDate" : "endDate";
  }
  if (endDate) return "endDate";
  return startDate ? "startDate" : "deadlineDate";
}

function readDate(
  values: FormValues,
  name: "start" | "end" | "deadline",
  boundary: DateBoundary,
  errors: FieldErrors,
  kept: KeptDates,
): number | undefined {
  if (kept[name] !== undefined) return kept[name];
  const date = values[`${name}Date`];
  const time = values[`${name}Time`];
  if (!date) {
    if (time) errors[`${name}Date`] = "Podaj datę.";
    return undefined;
  }
  const parsed = fromWarsawInput({ date, time }, boundary);
  if (parsed.ok) return parsed.timestamp;
  if (parsed.reason === "nonexistent") {
    errors[`${name}Time`] = NONEXISTENT_MESSAGE;
  } else {
    errors[`${name}Date`] = BAD_DATE_MESSAGE;
  }
  return undefined;
}

const REQUIRED_MESSAGES: Partial<Record<string, string>> = {
  title: "Podaj tytuł.",
  summary: "Podaj streszczenie.",
};

const DATE_FIELDS: Partial<Record<string, FieldName>> = {
  startsAt: "startDate",
  endsAt: "endDate",
  deadline: "deadlineDate",
};

type Issue = { code?: string; path: PropertyKey[] };

function messageFor(
  { code, path }: Issue,
  { startsAt, endsAt }: { startsAt?: number; endsAt?: number },
): [FieldName, string] {
  const field = String(path[0]);
  const dateField = DATE_FIELDS[field];
  if (dateField !== undefined) {
    if (code !== "custom") return [dateField, BAD_DATE_MESSAGE];
    if (field === "endsAt") {
      return [dateField, "Koniec nie może być przed początkiem."];
    }
    return [
      dateField,
      endsAt === undefined && startsAt !== undefined
        ? SIGNUP_AFTER_START_MESSAGE
        : "Zapisy nie mogą kończyć się po zakończeniu wydarzenia.",
    ];
  }
  if (field === "type") return ["type", "Wybierz rodzaj wpisu."];
  if (field === "url" && code !== "too_big") {
    return [
      "url",
      "Podaj adres zaczynający się od https://, bez spacji i bez hasła.",
    ];
  }
  if (field === "tags") {
    return [
      "tags",
      path.length > 1
        ? `Każdy tag może mieć najwyżej ${ENTRY_LIMITS.tag} znaków.`
        : `Podaj najwyżej ${ENTRY_LIMITS.tags} tagów.`,
    ];
  }
  if (field === "amountMaxPln") {
    return ["amountMaxPln", "Podaj kwotę w pełnych złotych, samymi cyframi."];
  }
  const name = field as FieldName & keyof typeof ENTRY_LIMITS;
  if (code === "too_small") {
    return [name, REQUIRED_MESSAGES[name] ?? "Uzupełnij to pole."];
  }
  if (code === "too_big") {
    return [name, `Najwyżej ${ENTRY_LIMITS[name]} znaków.`];
  }
  return [name, "Tekst zawiera uszkodzony znak. Usuń go i spróbuj ponownie."];
}

const optional = (value: string) => (value === "" ? undefined : value);

export type FormOptions = {
  sponsoring: boolean;
  noCrosspostLocked: boolean;
  incomplete?: FieldErrors;
  kept?: KeptDates;
};

/** Stored moments to take as they are instead of reading them back from the inputs. */
export type KeptDates = Partial<Record<"start" | "end" | "deadline", number>>;

export function toEntryFields(
  values: FormValues,
  { sponsoring, noCrosspostLocked, incomplete = {}, kept = {} }: FormOptions,
): { ok: true; fields: EntryFields } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const startsAt = readDate(values, "start", "start", errors, kept);
  const endsAt = readDate(values, "end", "end", errors, kept);
  const deadline = readDate(values, "deadline", "end", errors, kept);
  // A half-typed input says more than what its empty value leads to.
  Object.assign(errors, incomplete);
  const endIsBroken = !!(errors.endDate || errors.endTime);
  // Dropping the tick instead would publish a paid entry without its label.
  if (values.sponsored && !sponsoring) {
    errors.sponsored =
      "Oznaczanie treści sponsorowanych jest teraz wyłączone. Odznacz to pole albo wróć do wpisu później.";
  }
  const tags = values.tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const amount = values.amountMaxPln.replace(/\s/g, "");

  const parsed = EntryFields.safeParse({
    type: values.type,
    title: values.title,
    summary: values.summary,
    body: values.body.trim() ? values.body : undefined,
    organizer: optional(values.organizer.trim()),
    location: optional(values.location.trim()),
    isOnline: values.isOnline || undefined,
    url: optional(values.url),
    tags: tags.length > 0 ? tags : undefined,
    stages: values.stages.length > 0 ? values.stages : undefined,
    amountText: optional(values.amountText.trim()),
    // `Number` alone would also take "1e3" and "0x10".
    amountMaxPln: !amount
      ? undefined
      : /^\d+$/.test(amount)
        ? Number(amount)
        : NaN,
    cost: optional(values.cost),
    startsAt,
    endsAt,
    deadline,
    sponsored: values.sponsored || undefined,
    noCrosspost: (!noCrosspostLocked && values.noCrosspost) || undefined,
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      // Sign-up cannot be checked against an end that could not be read.
      const unchecked =
        issue.code === "custom" && issue.path[0] === "deadline" && endIsBroken;
      if (unchecked && endsAt === undefined) continue;
      const [field, message] = messageFor(issue, { startsAt, endsAt });
      errors[field] ??= message;
    }
  }
  if (!parsed.success || Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, fields: parsed.data };
}
