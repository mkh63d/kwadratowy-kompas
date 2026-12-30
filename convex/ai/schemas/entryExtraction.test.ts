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
  "unsure",
];
const NOT_NULLABLE = ["relevant", "confidence", "tags", "stages", "unsure"];
const DATES = ["startsAt", "endsAt", "deadline"];
const date = {
  year: null,
  month: 1,
  day: 16,
  time: null,
  quote: "16 stycznia",
};

const empty = {
  ...Object.fromEntries(PROPERTIES.map((name) => [name, null])),
  relevant: false,
  confidence: 0,
  tags: [],
  stages: [],
  unsure: [],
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

  it.each(DATES)("takes %s as date parts with a quote", (name) => {
    expect(accepts({ [name]: date })).toBe(true);
    expect(accepts({ [name]: { ...date, year: 2027, time: "17:00" } })).toBe(
      true,
    );
    expect(accepts({ [name]: "2027-03-31T23:59:00+02:00" })).toBe(false);
    expect(accepts({ [name]: { ...date, extra: 1 } })).toBe(false);
  });

  it.each(Object.keys(date))("rejects a date without %s", (part) => {
    const rest: Record<string, unknown> = { ...date };
    delete rest[part];
    expect(accepts({ deadline: rest })).toBe(false);
  });

  it.each(Object.keys(date))(
    "treats a null date %s per the contract",
    (part) => {
      expect(accepts({ deadline: { ...date, [part]: null } })).toBe(
        part === "year" || part === "time",
      );
    },
  );

  it("leaves date ranges to the code", () => {
    expect(
      accepts({ deadline: { ...date, month: 13, day: 40, time: "99:99" } }),
    ).toBe(true);
  });

  it("is accepted by a strict structured-output API", () => {
    const limits =
      /"(minimum|maximum|exclusiveMinimum|exclusiveMaximum|multipleOf|minLength|maxLength|minItems|maxItems|pattern|format)":/;
    const json = z.toJSONSchema(EntryExtraction);
    expect(JSON.stringify(json)).not.toMatch(limits);

    let objects = 0;
    const visit = (node: unknown) => {
      if (typeof node !== "object" || node === null) return;
      const schema = node as Record<string, unknown>;
      if (schema.type === "object") {
        objects++;
        expect(schema.additionalProperties).toBe(false);
        expect(schema.required).toStrictEqual(
          Object.keys(schema.properties as object),
        );
      }
      Object.values(schema).forEach(visit);
    };
    visit(json);
    expect(objects).toBe(1 + DATES.length);
  });
});
