import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type {
  EntryFields,
  EntryFieldsPatch,
} from "../../../convex/moderation/contract";
import { isEventType } from "../../../convex/lib/entryDates";
import { stageValidator } from "../../../convex/lib/enums";
import {
  impliedEventEnd,
  toWarsawInput,
  type DateBoundary,
} from "../../lib/dates";
import {
  changedFields,
  type FieldName,
  type FormValues,
  type KeptDates,
} from "./entryFormModel";

export type StoredEntry = NonNullable<
  FunctionReturnType<typeof api.moderation.queries.getEntry>
>;

function dateInput(at: number | undefined, boundary: DateBoundary) {
  return at === undefined
    ? { date: "", time: "" }
    : toWarsawInput(at, boundary);
}

// A textarea reports LF only, so another line break would read as a change once retyped.
const lines = (text: string) => text.replace(/\r\n?/g, "\n");

// Stored entries carry no mark for it, and such an end has to keep following the start.
function hasImpliedEnd({ type, startsAt, endsAt }: StoredEntry) {
  if (!isEventType(type) || startsAt === undefined) return false;
  return endsAt !== undefined && endsAt === impliedEventEnd(startsAt);
}

export function fromEntry(entry: StoredEntry): FormValues {
  const start = dateInput(entry.startsAt, "start");
  const end = dateInput(entry.endsAt, "end");
  const deadline = dateInput(entry.deadline, "end");
  return {
    type: entry.type,
    title: entry.title,
    summary: lines(entry.summary),
    body: lines(entry.body ?? ""),
    organizer: entry.organizer ?? "",
    location: entry.location ?? "",
    isOnline: entry.isOnline ?? false,
    url: entry.url ?? "",
    tags: entry.tags.join(", "),
    // The order the checkboxes produce, so that ticking back reads as unchanged.
    stages: stageValidator.members
      .map((member) => member.value)
      .filter((stage) => entry.stages?.includes(stage)),
    amountText: entry.amountText ?? "",
    amountMaxPln: entry.amountMaxPln?.toString() ?? "",
    cost: entry.cost ?? "",
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    deadlineDate: deadline.date,
    deadlineTime: deadline.time,
    sponsored: entry.sponsored,
    noCrosspost: entry.noCrosspost,
    endImplied: hasImpliedEnd(entry),
  };
}

/** The stored moments of the dates nobody retyped; the inputs show less than they hold. */
export function keptDates(entry: StoredEntry, values: FormValues): KeptDates {
  const initial = fromEntry(entry);
  const same = (name: "start" | "end" | "deadline") =>
    initial[`${name}Date`] === values[`${name}Date`] &&
    initial[`${name}Time`] === values[`${name}Time`];
  return {
    start: same("start") ? entry.startsAt : undefined,
    end: same("end") ? entry.endsAt : undefined,
    deadline: same("deadline") ? entry.deadline : undefined,
  };
}

const ENTRY_FIELD: Record<FieldName, keyof EntryFields> = {
  type: "type",
  title: "title",
  summary: "summary",
  body: "body",
  organizer: "organizer",
  location: "location",
  isOnline: "isOnline",
  url: "url",
  tags: "tags",
  stages: "stages",
  amountText: "amountText",
  amountMaxPln: "amountMaxPln",
  cost: "cost",
  startDate: "startsAt",
  startTime: "startsAt",
  endDate: "endsAt",
  endTime: "endsAt",
  deadlineDate: "deadline",
  deadlineTime: "deadline",
  sponsored: "sponsored",
  noCrosspost: "noCrosspost",
};

// What an emptied field is sent as, where the contract does not take `null`.
const EMPTIED: Partial<Record<keyof EntryFields, unknown>> = {
  tags: [],
  sponsored: false,
  noCrosspost: false,
};

export function patchOf(
  entry: StoredEntry,
  values: FormValues,
  fields: EntryFields,
  noCrosspostLocked: boolean,
): EntryFieldsPatch {
  const changed = changedFields(fromEntry(entry), values)
    .map((name) => ENTRY_FIELD[name])
    .filter((field) => !(noCrosspostLocked && field === "noCrosspost"));
  return Object.fromEntries(
    changed.map((field) => [
      field,
      fields[field] ?? (field in EMPTIED ? EMPTIED[field] : null),
    ]),
  );
}
