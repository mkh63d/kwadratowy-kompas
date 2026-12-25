import { z } from "zod";
import {
  costValidator,
  entryTypeValidator,
  stageValidator,
} from "../../lib/enums";

export const ENTRY_EXTRACTION_SCHEMA_NAME = "entryExtraction";

const text = () => z.string().nullable();
const dateTime = () => z.iso.datetime({ offset: true }).nullable();

// Structured-output APIs expect every property to be required, so "unknown" is null, never absent.
export const EntryExtraction = z.strictObject({
  relevant: z.boolean(),
  confidence: z.number().min(0).max(1),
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
  startsAt: dateTime(),
  endsAt: dateTime(),
  deadline: dateTime(),
});
export type EntryExtraction = z.infer<typeof EntryExtraction>;
