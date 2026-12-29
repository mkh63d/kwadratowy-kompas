import { describe, expect, it } from "vitest";
import { ENTRY_LIMITS, EntryFields } from "./contract";

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2027, 2, 15, 9);

const MINIMAL = {
  type: "event",
  title: "Meetup",
  summary: "Spotkanie",
} as const;

function badFields(fields: Record<string, unknown>): string[] {
  const result = EntryFields.safeParse({ ...MINIMAL, ...fields });
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.path.join("."));
}

describe("EntryFields", () => {
  it("accepts a minimal entry and trims title, summary and tags", () => {
    expect(
      EntryFields.parse({
        ...MINIMAL,
        title: "  Meetup ",
        summary: " Spotkanie\n",
        tags: [" ai "],
      }),
    ).toStrictEqual({ ...MINIMAL, tags: ["ai"] });
  });

  it("has the limits of the form and the server", () => {
    expect(ENTRY_LIMITS).toStrictEqual({
      title: 200,
      summary: 400,
      body: 10_000,
      organizer: 200,
      location: 200,
      amountText: 100,
      url: 2000,
      tags: 10,
      tag: 40,
    });
  });

  it("limits the length of a tag as it is stored, in lower case", () => {
    const longer = "\u0130" + "a".repeat(ENTRY_LIMITS.tag - 1);
    expect(badFields({ tags: [longer] })).toStrictEqual(["tags.0"]);
    expect(
      EntryFields.parse({ ...MINIMAL, tags: ["ŁÓDŹ"] }).tags,
    ).toStrictEqual(["łódź"]);
  });

  it("accepts an amount of zero", () => {
    expect(badFields({ amountMaxPln: 0 })).toStrictEqual([]);
  });

  it.each(["type", "title", "summary"])("requires %s", (field) => {
    expect(badFields({ [field]: undefined })).toStrictEqual([field]);
    expect(badFields({ [field]: null })).toStrictEqual([field]);
  });

  it.each(["title", "summary"])("refuses a blank %s", (field) => {
    expect(badFields({ [field]: "  \n " })).toStrictEqual([field]);
  });

  it.each([
    "title",
    "summary",
    "body",
    "organizer",
    "location",
    "amountText",
  ] as const)("limits the length of %s", (field) => {
    const max = ENTRY_LIMITS[field];
    expect(badFields({ [field]: "a".repeat(max) })).toStrictEqual([]);
    expect(badFields({ [field]: "a".repeat(max + 1) })).toStrictEqual([field]);
    expect(badFields({ [field]: "a\ud800" })).toStrictEqual([field]);
  });

  it("limits the number and the length of tags", () => {
    const tags = Array.from({ length: ENTRY_LIMITS.tags }, (_, n) => `t${n}`);
    expect(badFields({ tags })).toStrictEqual([]);
    expect(badFields({ tags: [...tags, "one-more"] })).toStrictEqual(["tags"]);
    expect(badFields({ tags: ["a".repeat(ENTRY_LIMITS.tag)] })).toStrictEqual(
      [],
    );
    expect(
      badFields({ tags: ["a".repeat(ENTRY_LIMITS.tag + 1)] }),
    ).toStrictEqual(["tags.0"]);
    expect(badFields({ tags: ["\udc00"] })).toStrictEqual(["tags.0"]);
  });

  it.each([
    "https://example.org",
    "https://example.org/a?b=c#d",
    `https://example.org/${"a".repeat(ENTRY_LIMITS.url - 20)}`,
  ])("accepts the url %s", (url) => {
    expect(badFields({ url })).toStrictEqual([]);
  });

  it.each([
    "",
    "example.org",
    "http://example.org",
    "javascript:alert(1)",
    "https:example.org",
    "https://someone@example.org",
    "https://someone:pass@example.org",
    "https://:pass@example.org",
    "https://example.org\\@other.example",
    "https://example.org\\path",
    "https://example.org/a b",
    " https://example.org",
    "https://example.org\n",
    "https://exa\tmple.org",
    "https://example.org/\u00a0",
    "https://example.org/\ud800",
    `https://example.org/${"a".repeat(ENTRY_LIMITS.url - 19)}`,
  ])("refuses the url %s", (url) => {
    expect(new Set(badFields({ url }))).toStrictEqual(new Set(["url"]));
  });

  it.each(["startsAt", "endsAt", "deadline"])(
    "keeps %s a whole number within 2000–2100",
    (field) => {
      const first = Date.UTC(2000, 0, 1);
      const last = Date.UTC(2101, 0, 1) - 1;
      expect(badFields({ [field]: first })).toStrictEqual([]);
      expect(badFields({ [field]: last })).toStrictEqual([]);
      for (const value of [first - 1, last + 1, first + 0.5, NaN]) {
        expect(badFields({ [field]: value })).toStrictEqual([field]);
      }
    },
  );

  it("refuses an end before the start", () => {
    expect(badFields({ startsAt: START, endsAt: START })).toStrictEqual([]);
    expect(badFields({ startsAt: START, endsAt: START - 1 })).toStrictEqual([
      "endsAt",
    ]);
  });

  it.each(["event", "szkolenie", "hackathon"])(
    "ends the sign-up of a %s by its end, or by its start without one",
    (type) => {
      const endsAt = START + DAY;
      expect(
        badFields({ type, startsAt: START, endsAt, deadline: endsAt }),
      ).toStrictEqual([]);
      expect(
        badFields({ type, startsAt: START, endsAt, deadline: endsAt + 1 }),
      ).toStrictEqual(["deadline"]);
      expect(
        badFields({ type, startsAt: START, deadline: START }),
      ).toStrictEqual([]);
      expect(
        badFields({ type, startsAt: START, deadline: START + 1 }),
      ).toStrictEqual(["deadline"]);
      expect(badFields({ type, endsAt, deadline: endsAt + 1 })).toStrictEqual([
        "deadline",
      ]);
      expect(badFields({ type, deadline: START })).toStrictEqual([]);
    },
  );

  it.each(["dofinansowanie", "konkurs", "ogloszenie", "news"])(
    "lets the deadline of a %s follow its start",
    (type) => {
      expect(
        badFields({ type, startsAt: START, deadline: START + DAY }),
      ).toStrictEqual([]);
    },
  );

  it.each([
    ["type", "meetup"],
    ["cost", "cheap"],
    ["amountMaxPln", -1],
    ["amountMaxPln", 1.5],
    ["isOnline", "yes"],
    ["sponsored", "true"],
    ["noCrosspost", 1],
  ])("refuses %s = %s", (field, value) => {
    expect(badFields({ [field]: value })).toStrictEqual([field]);
  });

  it("refuses an unknown stage and an unknown field", () => {
    expect(badFields({ stages: ["idea", "exit"] })).toStrictEqual(["stages.1"]);
    expect(EntryFields.safeParse({ ...MINIMAL, status: "x" }).success).toBe(
      false,
    );
  });
});
