import { z } from "zod";
import {
  costValidator,
  entryTypeValidator,
  stageValidator,
} from "../../lib/enums";

export const ENTRY_EXTRACTION_SCHEMA_NAME = "entryExtraction";

const text = () => z.string().nullable();
// No z.int(), .min() or .max(): they put limits into the JSON Schema, which some providers may refuse.
const date = () =>
  z
    .strictObject({
      year: z.number().nullable(),
      month: z.number(),
      day: z.number(),
      time: z.string().nullable(),
      quote: z.string(),
    })
    .nullable();

// Structured-output APIs expect every property to be required, so "unknown" is null, never absent.
export const EntryExtraction = z.strictObject({
  relevant: z.boolean(),
  confidence: z.number().refine((value) => value >= 0 && value <= 1),
  type: z
    .enum(entryTypeValidator.members.map((member) => member.value))
    .nullable(),
  title: text(),
  summary: text(),
  organizer: text(),
  location: text(),
  url: text(),
  amountText: text(),
  isOnline: z.boolean().nullable(),
  tags: z.array(z.string()),
  stages: z.array(z.enum(stageValidator.members.map((member) => member.value))),
  amountMaxPln: z.number().nullable(),
  cost: z.enum(costValidator.members.map((member) => member.value)).nullable(),
  startsAt: date(),
  endsAt: date(),
  deadline: date(),
  unsure: z.array(z.string()),
});
export type EntryExtraction = z.infer<typeof EntryExtraction>;
