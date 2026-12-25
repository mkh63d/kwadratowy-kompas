import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  costValidator,
  entryTypeValidator,
  stageValidator,
} from "../../lib/enums";
import {
  ENTRY_EXTRACTION_SCHEMA_NAME,
  EntryExtraction,
} from "./entryExtraction";

const PROPERTIES = [
  "relevant",
  "confidence",
  "type",
  "title",
  "summary",
  "organizer",
  "location",
  "url",
  "amountText",
  "isOnline",
  "tags",
  "stages",
  "amountMaxPln",
  "cost",
  "startsAt",
  "endsAt",
  "deadline",
];
const NOT_NULLABLE = ["relevant", "confidence", "tags", "stages"];

const empty = {
  ...Object.fromEntries(PROPERTIES.map((name) => [name, null])),
  relevant: false,
  confidence: 0,
  tags: [],
  stages: [],
};

const accepts = (patch: Record<string, unknown>) =>
  EntryExtraction.safeParse({ ...empty, ...patch }).success;

describe("EntryExtraction", () => {
  it("is named entryExtraction", () => {
    expect(ENTRY_EXTRACTION_SCHEMA_NAME).toBe("entryExtraction");
  });

  it("requires every property and allows no other in JSON Schema", () => {
    const json = z.toJSONSchema(EntryExtraction);
    expect(Object.keys(json.properties ?? {})).toStrictEqual(PROPERTIES);
    expect(json.required).toStrictEqual(PROPERTIES);
    expect(json.additionalProperties).toBe(false);
  });

  it.each(PROPERTIES)("rejects a reply without %s", (name) => {
    const rest: Record<string, unknown> = { ...empty };
    delete rest[name];
    expect(EntryExtraction.safeParse(rest).success).toBe(false);
  });

  it.each(PROPERTIES)("treats null for %s per the contract", (name) => {
    expect(accepts({ [name]: null })).toBe(!NOT_NULLABLE.includes(name));
  });

  it("rejects an unknown property", () => {
    expect(accepts({ extra: 1 })).toBe(false);
  });

  it.each([
    { name: "type", values: entryTypeValidator.members.map((m) => m.value) },
    { name: "cost", values: costValidator.members.map((m) => m.value) },
  ])("accepts exactly the $name enum", ({ name, values }) => {
    for (const value of values) expect(accepts({ [name]: value })).toBe(true);
    expect(accepts({ [name]: "other" })).toBe(false);
  });

  it("accepts exactly the stage enum", () => {
    const stages = stageValidator.members.map((m) => m.value);
    expect(accepts({ stages })).toBe(true);
    expect(accepts({ stages: ["other"] })).toBe(false);
  });

  it("keeps confidence within 0 and 1", () => {
    expect(accepts({ confidence: 1 })).toBe(true);
    expect(accepts({ confidence: -0.1 })).toBe(false);
    expect(accepts({ confidence: 1.1 })).toBe(false);
  });

  it.each(["startsAt", "endsAt", "deadline"])(
    "takes %s only as a date-time with an offset",
    (name) => {
      expect(accepts({ [name]: "2027-03-31T23:59:00+02:00" })).toBe(true);
      expect(accepts({ [name]: "2027-03-31T21:59:00Z" })).toBe(true);
      expect(accepts({ [name]: "2027-03-31T23:59:00" })).toBe(false);
      expect(accepts({ [name]: "2027-03-31" })).toBe(false);
    },
  );
});
