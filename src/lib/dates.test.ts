import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatDate,
  formatDateRange,
  formatDateTime,
  fromWarsawInput,
  impliedEventEnd,
  toWarsawInput,
  type DateBoundary,
} from "./dates";

const utc = (iso: string) => Date.parse(`${iso}Z`);

function parse(date: string, time: string, boundary: DateBoundary = "start") {
  return fromWarsawInput({ date, time }, boundary);
}

const at = (timestamp: number) => ({ ok: true, timestamp });
const invalid = { ok: false, reason: "invalid" };
const nonexistent = { ok: false, reason: "nonexistent" };

describe("fromWarsawInput", () => {
  it.each([
    ["winter", "2027-01-15", "12:30", "2027-01-15T11:30"],
    ["summer", "2027-07-15", "12:30", "2027-07-15T10:30"],
    ["midnight", "2027-07-15", "00:00", "2027-07-14T22:00"],
    ["last minute", "2027-01-15", "23:59", "2027-01-15T22:59"],
    ["new year", "2027-01-01", "00:00", "2026-12-31T23:00"],
    ["leap day", "2028-02-29", "08:00", "2028-02-29T07:00"],
  ])("reads a Warsaw time: %s", (_, date, time, expected) => {
    expect(parse(date, time)).toEqual(at(utc(expected)));
  });

  it.each([
    ["before the spring change", "2027-03-28", "01:59", "2027-03-28T00:59"],
    ["after the spring change", "2027-03-28", "03:00", "2027-03-28T01:00"],
    ["before the autumn change", "2027-10-31", "01:59", "2027-10-30T23:59"],
    ["after the autumn change", "2027-10-31", "03:00", "2027-10-31T02:00"],
  ])("reads a time %s", (_, date, time, expected) => {
    expect(parse(date, time)).toEqual(at(utc(expected)));
  });

  it.each(["02:00", "02:30", "02:59"])(
    "reports %s on the spring change day as nonexistent",
    (time) => {
      expect(parse("2027-03-28", time)).toEqual(nonexistent);
    },
  );

  it.each([
    ["02:00", "2027-10-31T00:00"],
    ["02:30", "2027-10-31T00:30"],
    ["02:59", "2027-10-31T00:59"],
  ])("takes the earlier instant of the doubled %s", (time, expected) => {
    expect(parse("2027-10-31", time)).toEqual(at(utc(expected)));
  });

  it("stores a start without a time as 00:00", () => {
    expect(parse("2027-03-28", "", "start")).toEqual(
      at(utc("2027-03-27T23:00")),
    );
  });

  it("stores an end without a time as 23:59", () => {
    expect(parse("2027-03-28", "", "end")).toEqual(at(utc("2027-03-28T21:59")));
  });

  it.each([
    ["30 February", "2027-02-30", "10:00"],
    ["29 February in a common year", "2027-02-29", "10:00"],
    ["31 April", "2027-04-31", ""],
    ["month 13", "2027-13-01", "10:00"],
    ["day 0", "2027-01-00", "10:00"],
    ["25:61", "2027-01-15", "25:61"],
    ["24:00", "2027-01-15", "24:00"],
    ["minute 60", "2027-01-15", "10:60"],
    ["seconds", "2027-01-15", "10:00:00"],
    ["a one digit hour", "2027-01-15", "9:00"],
    ["an empty date", "", "10:00"],
    ["a Polish date format", "15.01.2027", "10:00"],
    ["a year before 2000", "1999-12-31", "10:00"],
    ["a half typed year", "0202-01-15", "10:00"],
    ["a year after 2100", "2101-01-01", "10:00"],
  ])("refuses %s", (_, date, time) => {
    expect(parse(date, time)).toEqual(invalid);
  });
});

describe("toWarsawInput", () => {
  it("returns the Warsaw date and time", () => {
    expect(toWarsawInput(utc("2027-07-14T22:30"), "start")).toEqual({
      date: "2027-07-15",
      time: "00:30",
    });
  });

  it.each([
    ["start", "00:00", ""],
    ["start", "23:59", "23:59"],
    ["end", "23:59", ""],
    ["end", "00:00", "00:00"],
  ] as const)("shows a stored %s of %s as %j", (boundary, time, shown) => {
    const parsed = parse("2027-07-15", time);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(toWarsawInput(parsed.timestamp, boundary).time).toBe(shown);
  });

  it("gives the same text for both instants of the doubled hour", () => {
    const expected = { date: "2027-10-31", time: "02:30" };
    expect(toWarsawInput(utc("2027-10-31T00:30"), "start")).toEqual(expected);
    expect(toWarsawInput(utc("2027-10-31T01:30"), "start")).toEqual(expected);
  });
});

describe("impliedEventEnd", () => {
  it.each([
    ["2027-07-14T22:00", "2027-07-15T21:59"],
    ["2027-03-27T23:00", "2027-03-28T21:59"],
    ["2027-10-30T22:00", "2027-10-31T22:59"],
  ])("ends a date-only start %s at 23:59 that day", (start, end) => {
    expect(impliedEventEnd(utc(start))).toBe(utc(end));
  });

  it("adds no end to a start with a time", () => {
    expect(impliedEventEnd(utc("2027-07-15T08:00"))).toBeUndefined();
  });
});

describe("formatting", () => {
  const warsaw = (date: string, time: string) => {
    const parsed = parse(date, time);
    if (!parsed.ok) throw new Error(parsed.reason);
    return parsed.timestamp;
  };

  it("formats the Warsaw date in Polish", () => {
    expect(formatDate(utc("2027-02-28T23:30"))).toBe("1 marca 2027");
  });

  it.each([
    ["00:00", "start", "15 lipca 2027"],
    ["23:59", "end", "15 lipca 2027"],
    ["00:00", "end", "15 lipca 2027, 00:00"],
    ["23:59", "start", "15 lipca 2027, 23:59"],
    ["09:05", "start", "15 lipca 2027, 09:05"],
    ["00:00", undefined, "15 lipca 2027, 00:00"],
  ] as const)("formats %s as a %s", (time, boundary, expected) => {
    expect(formatDateTime(warsaw("2027-07-15", time), boundary)).toBe(expected);
  });

  it.each([
    ["no end", "10:00", undefined, "15 lipca 2027, 10:00"],
    ["a whole day", "00:00", ["15", "23:59"], "15 lipca 2027"],
    ["hours of a day", "10:00", ["15", "12:00"], "15 lipca 2027, 10:00–12:00"],
    ["no end time", "10:00", ["15", "23:59"], "15 lipca 2027, 10:00"],
    [
      "no start time",
      "00:00",
      ["15", "12:00"],
      "15 lipca 2027 – 15 lipca 2027, 12:00",
    ],
    ["whole days", "00:00", ["17", "23:59"], "15 lipca 2027 – 17 lipca 2027"],
    [
      "days with times",
      "10:00",
      ["17", "12:00"],
      "15 lipca 2027, 10:00 – 17 lipca 2027, 12:00",
    ],
  ] as const)("formats a range: %s", (_, startTime, end, expected) => {
    const endsAt = end && warsaw(`2027-07-${end[0]}`, end[1]);
    expect(formatDateRange(warsaw("2027-07-15", startTime), endsAt)).toBe(
      expected,
    );
  });
});

describe("the browser's time zone and locale", () => {
  const RealFormat = Intl.DateTimeFormat;

  afterEach(() => {
    vi.unstubAllEnvs();
    Intl.DateTimeFormat = RealFormat;
    vi.resetModules();
  });

  it.each([
    ["America/Los_Angeles", 480],
    ["Pacific/Auckland", -780],
    ["Asia/Kolkata", -330],
  ])("do not change any result: %s", async (zone, januaryOffset) => {
    vi.stubEnv("TZ", zone);
    let created = 0;
    Intl.DateTimeFormat = new Proxy(RealFormat, {
      construct(target, [locale, options]: [string?, object?]) {
        created++;
        return new target(locale ?? "ar-EG", options);
      },
    });
    expect(new Date(utc("2027-01-15T12:00")).getTimezoneOffset()).toBe(
      januaryOffset,
    );

    vi.resetModules();
    const dates = await import("./dates");
    const createdOnLoad = created;

    const timestamp = utc("2027-07-14T22:30");
    expect(
      dates.fromWarsawInput({ date: "2027-07-15", time: "00:30" }, "start"),
    ).toEqual(at(timestamp));
    expect(dates.fromWarsawInput(skipped, "start")).toEqual(nonexistent);
    expect(dates.toWarsawInput(timestamp, "start")).toEqual({
      date: "2027-07-15",
      time: "00:30",
    });
    expect(dates.formatDateTime(timestamp)).toBe("15 lipca 2027, 00:30");
    expect(created).toBe(createdOnLoad);
  });

  const skipped = { date: "2027-03-28", time: "02:30" };
});
