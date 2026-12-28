import { describe, expect, it } from "vitest";
import {
  activeUntil,
  entryTiming,
  hasEnded,
  isEventType,
  NEWS_SORT_BASE,
  sortAtOf,
  UNDATED_SORT_BASE,
  type EntryDates,
  type EntryTiming,
} from "./entryDates";
import { entryTypeValidator, type EntryType } from "./enums";

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2027, 2, 10, 12);
const START = NOW + 100 * HOUR;
const END = NOW + 200 * HOUR;
const DEADLINE = NOW + 50 * HOUR;
const CREATED = NOW - 500 * HOUR;
const PUBLISHED = NOW - 400 * HOUR;

const EVENTS = ["event", "szkolenie", "hackathon"] as const;
const CALLS = ["dofinansowanie", "konkurs", "ogloszenie"] as const;
const ALL_DATES = { startsAt: START, endsAt: END, deadline: DEADLINE };

type Dates = Omit<EntryDates, "type">;

function forEach<T extends EntryType, Row extends unknown[]>(
  types: readonly T[],
  rows: Row[],
): [T, ...Row][] {
  return types.flatMap((type) =>
    rows.map((row): [T, ...Row] => [type, ...row]),
  );
}

describe("isEventType", () => {
  it.each(entryTypeValidator.members.map((member) => member.value))(
    "%s",
    (type) => {
      expect(isEventType(type)).toBe(
        (EVENTS as readonly EntryType[]).includes(type),
      );
    },
  );
});

describe("activeUntil", () => {
  it.each(
    forEach<EntryType, [string, Dates, number | null]>(EVENTS, [
      ["endsAt first", ALL_DATES, END],
      [
        "startsAt + 6 h next",
        { startsAt: START, deadline: DEADLINE },
        START + 6 * HOUR,
      ],
      ["deadline last", { deadline: DEADLINE }, DEADLINE],
      ["nothing without dates", {}, null],
    ]),
  )("%s: %s", (type, _row, dates, expected) => {
    expect(activeUntil({ type, ...dates })).toBe(expected);
  });

  it.each(
    forEach<EntryType, [string, Dates, number | null]>(CALLS, [
      ["deadline first", ALL_DATES, DEADLINE],
      ["endsAt next", { startsAt: START, endsAt: END }, END],
      ["startsAt alone never ends", { startsAt: START }, null],
      ["nothing without dates", {}, null],
    ]),
  )("%s: %s", (type, _row, dates, expected) => {
    expect(activeUntil({ type, ...dates })).toBe(expected);
  });

  it("is null for news whatever the dates", () => {
    expect(activeUntil({ type: "news", ...ALL_DATES })).toBeNull();
  });
});

describe("hasEnded", () => {
  it.each([
    ["before the end", NOW + 1, false],
    ["at the end", NOW, false],
    ["after the end", NOW - 1, true],
  ])("is decided %s", (_name, deadline, expected) => {
    expect(hasEnded({ type: "konkurs", deadline }, NOW)).toBe(expected);
  });

  it("is false for an entry that never ends", () => {
    expect(hasEnded({ type: "konkurs", startsAt: 0 }, NOW)).toBe(false);
    expect(hasEnded({ type: "news", deadline: 0 }, NOW)).toBe(false);
  });
});

describe("entryTiming", () => {
  it.each(
    forEach<EntryType, [string, Dates, EntryTiming]>(EVENTS, [
      ["over", { startsAt: NOW - 10 * HOUR, endsAt: NOW - 1 }, "ended"],
      ["ends now", { startsAt: NOW - HOUR, endsAt: NOW }, "ongoing"],
      ["starts now", { startsAt: NOW }, "ongoing"],
      ["6 h after the start", { startsAt: NOW - 6 * HOUR }, "ongoing"],
      ["past the 6 h", { startsAt: NOW - 6 * HOUR - 1 }, "ended"],
      [
        "under way with sign-up closed",
        { startsAt: NOW - HOUR, deadline: NOW - 2 * HOUR },
        "ongoing",
      ],
      [
        "sign-up closed, not started",
        { startsAt: START, deadline: NOW - 1 },
        "signup_closed",
      ],
      ["sign-up closes now", { startsAt: START, deadline: NOW }, null],
      ["only a passed deadline", { deadline: NOW - 1 }, "ended"],
      ["upcoming", { startsAt: START, deadline: DEADLINE }, null],
      ["no dates", {}, null],
    ]),
  )("%s: %s", (type, _row, dates, expected) => {
    expect(entryTiming({ type, ...dates }, NOW)).toBe(expected);
  });

  it.each(
    forEach<EntryType, [string, Dates, EntryTiming]>(CALLS, [
      ["deadline passed", { deadline: NOW - 1 }, "ended"],
      ["open", { startsAt: NOW - HOUR, deadline: NOW + 1 }, null],
      ["opened, no closing date", { startsAt: NOW - HOUR }, null],
    ]),
  )("%s: %s", (type, _row, dates, expected) => {
    expect(entryTiming({ type, ...dates }, NOW)).toBe(expected);
  });

  it("is null for news", () => {
    expect(entryTiming({ type: "news", ...ALL_DATES }, END + 1)).toBeNull();
  });
});

describe("sortAtOf", () => {
  it("has bases above any real date, news above undated", () => {
    expect(UNDATED_SORT_BASE).toBe(1e14);
    expect(NEWS_SORT_BASE).toBe(2e14);
    expect(UNDATED_SORT_BASE - PUBLISHED).toBeGreaterThan(Date.UTC(2101, 0));
    expect(NEWS_SORT_BASE - PUBLISHED).toBeGreaterThan(UNDATED_SORT_BASE);
  });

  it.each(
    forEach<EntryType, [string, Dates, number]>(EVENTS, [
      ["startsAt first", ALL_DATES, START],
      ["deadline next", { endsAt: END, deadline: DEADLINE }, DEADLINE],
      ["endsAt last", { endsAt: END }, END],
      ["undated", {}, UNDATED_SORT_BASE - PUBLISHED],
    ]),
  )("%s: %s", (type, _row, dates, expected) => {
    const entry = { type, ...dates, publishedAt: PUBLISHED };
    expect(sortAtOf(entry, CREATED)).toBe(expected);
  });

  it.each(
    forEach<EntryType, [string, Dates, number]>(CALLS, [
      ["deadline first", ALL_DATES, DEADLINE],
      ["endsAt next", { startsAt: START, endsAt: END }, END],
      ["only startsAt", { startsAt: START }, UNDATED_SORT_BASE - PUBLISHED],
      ["undated", {}, UNDATED_SORT_BASE - PUBLISHED],
    ]),
  )("%s: %s", (type, _row, dates, expected) => {
    const entry = { type, ...dates, publishedAt: PUBLISHED };
    expect(sortAtOf(entry, CREATED)).toBe(expected);
  });

  it("orders news by publication, ignoring dates", () => {
    const news = { type: "news" as const, ...ALL_DATES };
    expect(sortAtOf({ ...news, publishedAt: PUBLISHED }, CREATED)).toBe(
      NEWS_SORT_BASE - PUBLISHED,
    );
    expect(sortAtOf(news, CREATED)).toBe(NEWS_SORT_BASE - CREATED);
  });

  it("uses createdAt for an unpublished undated entry", () => {
    expect(sortAtOf({ type: "konkurs" }, CREATED)).toBe(
      UNDATED_SORT_BASE - CREATED,
    );
  });

  it("puts undated entries last, the newest of them first", () => {
    const dated = sortAtOf({ type: "konkurs", deadline: END }, CREATED);
    const newer = sortAtOf({ type: "konkurs" }, CREATED + 1);
    const older = sortAtOf({ type: "konkurs" }, CREATED);
    expect([older, dated, newer].sort((a, b) => a - b)).toEqual([
      dated,
      newer,
      older,
    ]);
  });
});

describe("a training with sign-up until 1 March, held on 15 March", () => {
  const training: EntryDates = {
    type: "szkolenie",
    startsAt: Date.parse("2027-03-15T00:00:00+01:00"),
    endsAt: Date.parse("2027-03-15T23:59:00+01:00"),
    deadline: Date.parse("2027-03-01T23:59:00+01:00"),
  };

  it("is sorted by 15 March", () => {
    expect(sortAtOf(training, CREATED)).toBe(training.startsAt);
  });

  it.each<[string, EntryTiming]>([
    ["2027-03-01T12:00:00+01:00", null],
    ["2027-03-02T00:00:00+01:00", "signup_closed"],
    ["2027-03-15T12:00:00+01:00", "ongoing"],
    ["2027-03-16T00:00:00+01:00", "ended"],
  ])("at %s is %s", (at, expected) => {
    expect(entryTiming(training, Date.parse(at))).toBe(expected);
  });
});
