// No server imports: the frontend may import this module.
import { z } from "zod";
import { isEventType } from "../lib/entryDates";
import {
  costValidator,
  entryTypeValidator,
  stageValidator,
} from "../lib/enums";

export const ENTRY_LIMITS = {
  title: 200,
  summary: 400,
  body: 10_000,
  organizer: 200,
  location: 200,
  amountText: 100,
  url: 2000,
  tags: 10,
  tag: 40,
} as const;

const FIRST_DATE = Date.UTC(2000, 0, 1);
const AFTER_LAST_DATE = Date.UTC(2101, 0, 1);

// Convex refuses a string with a lone surrogate.
const isWellFormed = (value: string) => !/\p{Surrogate}/u.test(value);
const WELL_FORMED = "must not contain a lone surrogate";

const text = (max: number) =>
  z.string().max(max).refine(isWellFormed, WELL_FORMED);

const requiredText = (max: number) =>
  z.string().trim().min(1).max(max).refine(isWellFormed, WELL_FORMED);

function hasNoCredentials(value: string): boolean {
  const { username, password } = new URL(value);
  return username === "" && password === "";
}

// Checked before `z.url`, which silently drops outer spaces, tabs and newlines. Browsers read
// a backslash as a slash and other URL parsers do not, so the two could see different hosts.
const Url = z
  .string()
  .refine(
    (value) => !/[\s\\]/.test(value),
    "must not contain a space or a backslash",
  )
  .pipe(
    // `z.url` alone accepts `https:example.org`, which a browser resolves as a relative link.
    z
      .url({ protocol: /^https$/, abort: true })
      .regex(/^https:\/\//i)
      .max(ENTRY_LIMITS.url)
      .refine(isWellFormed, WELL_FORMED)
      .refine(hasNoCredentials, "must not contain a user name or password"),
  );

const date = z
  .int()
  .min(FIRST_DATE)
  .max(AFTER_LAST_DATE - 1);

export const EntryFields = z
  .strictObject({
    type: z.literal(entryTypeValidator.members.map((member) => member.value)),
    title: requiredText(ENTRY_LIMITS.title),
    summary: requiredText(ENTRY_LIMITS.summary),
    body: text(ENTRY_LIMITS.body).optional(),
    organizer: text(ENTRY_LIMITS.organizer).optional(),
    location: text(ENTRY_LIMITS.location).optional(),
    isOnline: z.boolean().optional(),
    url: Url.optional(),
    tags: z
      .array(
        z
          .string()
          .trim()
          // Tags are stored lower-cased, which can make one longer (U+0130).
          .overwrite((tag) => tag.toLocaleLowerCase("pl"))
          .max(ENTRY_LIMITS.tag)
          .refine(isWellFormed, WELL_FORMED),
      )
      .max(ENTRY_LIMITS.tags)
      .optional(),
    stages: z
      .array(z.literal(stageValidator.members.map((member) => member.value)))
      .optional(),
    amountText: text(ENTRY_LIMITS.amountText).optional(),
    amountMaxPln: z.int().nonnegative().optional(),
    cost: z
      .literal(costValidator.members.map((member) => member.value))
      .optional(),
    startsAt: date.optional(),
    endsAt: date.optional(),
    deadline: date.optional(),
    sponsored: z.boolean().optional(),
    noCrosspost: z.boolean().optional(),
  })
  .superRefine(({ type, startsAt, endsAt, deadline }, ctx) => {
    if (startsAt !== undefined && endsAt !== undefined && endsAt < startsAt) {
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "must not be before the start",
      });
    }
    const signupLimit = endsAt ?? startsAt;
    if (
      isEventType(type) &&
      deadline !== undefined &&
      signupLimit !== undefined &&
      deadline > signupLimit
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["deadline"],
        message: "sign-up must not end after the event",
      });
    }
  });

export type EntryFields = z.output<typeof EntryFields>;

type RequiredField = "type" | "title" | "summary";
type NeverNull = RequiredField | "tags" | "sponsored" | "noCrosspost";

// Changed fields only; `null` empties an optional one.
export type EntryFieldsPatch = {
  [Field in keyof EntryFields]?: Field extends NeverNull
    ? EntryFields[Field]
    : EntryFields[Field] | null;
};
