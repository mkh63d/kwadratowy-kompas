import { describe, expect, it, vi } from "vitest";
import { fromWarsawInput, type DateBoundary } from "../../lib/dates";
import {
  amountOf,
  dateBadge,
  headlineOf,
  labelsOf,
  mainDate,
  placeOf,
  shortDate,
} from "./cardData";
import { entry } from "./testEntry";

function at(date: string, time = "", boundary: DateBoundary = "start") {
  const parsed = fromWarsawInput({ date, time }, boundary);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.timestamp;
}

describe("mainDate", () => {
  it("shows an event start, hiding a time that is not known", () => {
    expect(
      mainDate(entry({ type: "event", startsAt: at("2027-03-15") })),
    ).toEqual({ text: "15 marca 2027", dateTime: "2027-03-15" });
  });

  it("shows an event range in Warsaw time", () => {
    const date = mainDate(
      entry({
        type: "hackathon",
        startsAt: at("2027-07-01", "10:00"),
        endsAt: at("2027-07-01", "18:00"),
      }),
    );
    expect(date).toEqual({
      text: "1 lipca 2027, 10:00–18:00",
      dateTime: "2027-07-01T08:00:00.000Z",
    });
  });

  it.each(["dofinansowanie", "konkurs", "ogloszenie"] as const)(
    "shows the deadline of a %s, not its start",
    (type) => {
      const date = mainDate(
        entry({
          type,
          startsAt: at("2027-01-01"),
          deadline: at("2027-03-01", "", "end"),
        }),
      );
      expect(date).toEqual({
        text: "Do 1 marca 2027",
        dateTime: "2027-03-01",
      });
    },
  );

  it("falls back to the end of a call without a deadline", () => {
    const endsAt = at("2027-03-01", "", "end");
    expect(mainDate(entry({ type: "konkurs", endsAt })).text).toBe(
      "Do 1 marca 2027",
    );
  });

  it.each([
    ["konkurs", "Do 1 marca 2027"],
    ["event", "Do 2 marca 2027"],
  ] as const)("picks between both dates of a %s", (type, text) => {
    const deadline = at("2027-03-01", "", "end");
    const endsAt = at("2027-03-02", "", "end");
    expect(mainDate(entry({ type, deadline, endsAt })).text).toBe(text);
  });

  it("shows the deadline of an event without a start", () => {
    const deadline = at("2027-03-01", "12:00");
    expect(mainDate(entry({ type: "szkolenie", deadline })).text).toBe(
      "Do 1 marca 2027, 12:00",
    );
  });

  it("says there is no date", () => {
    expect(mainDate(entry({ type: "konkurs" }))).toEqual({
      text: "Bez terminu",
    });
  });
});

describe("shortDate", () => {
  const now = at("2027-01-10", "12:00");
  const event = (from: string, to?: string) =>
    entry({
      type: "event",
      startsAt: at(from),
      endsAt: to === undefined ? undefined : at(to, "", "end"),
    });

  it.each([
    ["2027-01-14", undefined, "14 sty"],
    ["2027-01-14", "2027-01-14", "14 sty"],
    ["2027-01-23", "2027-01-25", "23–25 sty"],
    ["2027-01-31", "2027-02-01", "31 sty – 1 lut"],
    ["2027-01-28", "2027-02-03", "28 sty – 3 lut"],
    ["2027-09-30", "2027-10-01", "30 wrz – 1 paź"],
  ])("shows an event from %s to %s as %s", (from, to, text) => {
    expect(shortDate(event(from, to), now).text).toBe(text);
  });

  it("names both years of a range that crosses into a far year", () => {
    expect(shortDate(event("2027-12-30", "2028-01-02"), now).text).toBe(
      "30 gru 2027 – 2 sty 2028",
    );
  });

  it("names no year for a near range across the new year", () => {
    const date = shortDate(event("2027-12-30", "2028-01-02"), at("2027-12-01"));
    expect(date.text).toBe("30 gru – 2 sty");
  });

  it("does not take the same month of two years for one month", () => {
    expect(shortDate(event("2027-01-14", "2028-01-15"), now).text).toBe(
      "14 sty 2027 – 15 sty 2028",
    );
  });

  // 299 and 300 calendar days after and before 10 January 2027.
  it.each([
    ["2027-11-05", "5 lis"],
    ["2027-11-06", "6 lis 2027"],
    ["2026-03-17", "17 mar"],
    ["2026-03-16", "16 mar 2026"],
  ])("adds the year to a date far from now: %s", (from, text) => {
    expect(shortDate(event(from), now).text).toBe(text);
  });

  it("counts the 300 days by calendar day, whatever the hour", () => {
    for (const time of ["00:00", "23:59"]) {
      const then = at("2027-01-10", time);
      expect(shortDate(event("2027-11-05"), then).text).toBe("5 lis");
      expect(shortDate(event("2027-11-06"), then).text).toBe("6 lis 2027");
    }
  });

  it("adds one year to a range when either end is far", () => {
    expect(shortDate(event("2027-11-05", "2027-11-06"), now).text).toBe(
      "5–6 lis 2027",
    );
  });

  it("adds the year when only the start is far", () => {
    expect(shortDate(event("2026-01-01", "2027-03-01"), now).text).toBe(
      "1 sty 2026 – 1 mar 2027",
    );
  });

  it.each([
    ["2027-01-18", "Do 18 stycznia"],
    ["2027-11-05", "Do 5 listopada"],
    ["2027-11-06", "Do 6 listopada 2027"],
  ])("shows a deadline of %s as %s", (date, text) => {
    const deadline = at(date, "", "end");
    expect(shortDate(entry({ type: "konkurs", deadline }), now).text).toBe(
      text,
    );
  });

  it("takes the day in Warsaw, on both sides of midnight", () => {
    const startsAt = Date.parse("2027-01-31T23:30Z");
    expect(shortDate(entry({ type: "event", startsAt }), now)).toEqual({
      text: "1 lut",
      dateTime: "2027-01-31T23:30:00.000Z",
    });
    const deadline = Date.parse("2027-07-31T21:59Z");
    expect(shortDate(entry({ type: "konkurs", deadline }), now).text).toBe(
      "Do 31 lipca",
    );
    const nextDay = Date.parse("2027-07-31T22:30Z");
    expect(
      shortDate(entry({ type: "konkurs", deadline: nextDay }), now).text,
    ).toBe("Do 1 sierpnia");
  });

  it("formats the days whatever the zone of the machine", async () => {
    const Real = Intl.DateTimeFormat;
    // A machine west of UTC: the zone a formatter gets when it names none.
    const spy = vi
      .spyOn(Intl, "DateTimeFormat")
      .mockImplementation(function (locales, options) {
        return new Real(locales, { timeZone: "Pacific/Pago_Pago", ...options });
      });
    try {
      vi.resetModules();
      const fresh = await import("./cardData");
      const deadline = at("2027-01-18", "", "end");
      expect([
        fresh.shortDate(event("2027-01-14"), now).text,
        fresh.shortDate(entry({ type: "konkurs", deadline }), now).text,
      ]).toEqual(["14 sty", "Do 18 stycznia"]);
    } finally {
      spy.mockRestore();
    }
  });

  it("counts an event that ends at midnight into the next day, as mainDate", () => {
    const night = entry({
      type: "event",
      startsAt: at("2027-01-14", "20:00"),
      endsAt: at("2027-01-15", "00:00", "end"),
    });
    expect(mainDate(night).text).toContain("15 stycznia");
    expect(shortDate(night, now).text).toBe("14–15 sty");
  });

  it.each([
    { type: "event", startsAt: at("2027-03-15", "10:00") },
    { type: "szkolenie", deadline: at("2027-03-01", "", "end") },
    { type: "konkurs", deadline: at("2027-03-01", "12:00") },
    { type: "konkurs" },
  ] as const)("has the machine date of mainDate: %o", (fields) => {
    const dated = entry(fields);
    expect(shortDate(dated, now).dateTime).toBe(mainDate(dated).dateTime);
  });

  it("says there is no date", () => {
    expect(shortDate(entry({ type: "konkurs" }), now)).toEqual({
      text: "Bez terminu",
    });
  });
});

describe("labelsOf", () => {
  const start = at("2027-03-15", "10:00");
  const event = entry({
    type: "event",
    startsAt: start,
    endsAt: start + 3_600_000,
    deadline: start - 86_400_000,
  });

  it.each([
    [start - 2 * 86_400_000, []],
    [start - 3_600_000, ["Zapisy zamknięte"]],
    [start, ["Trwa"]],
    [start + 3_600_001, ["Zakończone"]],
  ])("names the timing at %i", (now, labels) => {
    expect(labelsOf(event, now)).toEqual(labels);
  });

  it("gives a cancelled entry no timing label", () => {
    const cancelled = {
      ...event,
      archived: true,
      archiveReason: "cancelled" as const,
    };
    expect(labelsOf(cancelled, start)).toEqual([]);
  });

  it.each(["expired", "manual"] as const)(
    "keeps the timing label of an entry archived as %s",
    (archiveReason) => {
      const archived = { ...event, archived: true, archiveReason };
      expect(labelsOf(archived, start)).toEqual(["Trwa"]);
    },
  );

  it("adds the featured and sponsored labels", () => {
    expect(labelsOf(entry({ featured: true, sponsored: true }), start)).toEqual(
      ["Wyróżnione", "Sponsorowane"],
    );
  });
});

describe("amountOf", () => {
  it("prefers the written amount and formats the number otherwise", () => {
    expect(amountOf(entry({ amountText: "do 5%", amountMaxPln: 7 }))).toBe(
      "do 5%",
    );
    expect(amountOf(entry({ amountMaxPln: 50_000 }))).toMatch(
      /^do 50\s000\szł$/,
    );
    expect(amountOf(entry({ amountMaxPln: 0 }))).toBeUndefined();
    expect(amountOf(entry({}))).toBeUndefined();
  });
});

describe("headlineOf", () => {
  const now = at("2027-01-02");

  it.each(["event", "hackathon", "szkolenie"] as const)(
    "takes the date of %s, with the amount below",
    (type) => {
      expect(
        headlineOf(
          entry({ type, startsAt: at("2027-01-14"), amountText: "do 500 zł" }),
          now,
        ),
      ).toEqual({
        big: { text: "14 sty", dateTime: "2027-01-14" },
        other: { text: "do 500 zł" },
      });
    },
  );

  it.each(["dofinansowanie", "konkurs", "ogloszenie"] as const)(
    "takes the trimmed amount of %s, with the full date below",
    (type) => {
      expect(
        headlineOf(
          entry({
            type,
            deadline: at("2027-01-18", "", "end"),
            amountText: "  do 5000 zł ",
          }),
          now,
        ),
      ).toEqual({
        big: { text: "do 5000 zł" },
        other: { text: "Do 18 stycznia 2027", dateTime: "2027-01-18" },
      });
    },
  );

  it.each([undefined, "   "])(
    "falls back to the date without an amount (%j)",
    (amountText) => {
      expect(
        headlineOf(
          entry({ deadline: at("2027-01-18", "", "end"), amountText }),
          now,
        ),
      ).toEqual({
        big: { text: "Do 18 stycznia", dateTime: "2027-01-18" },
        other: undefined,
      });
    },
  );

  it("keeps the amount of news below the date", () => {
    expect(
      headlineOf(entry({ type: "news", amountText: "do 500 zł" }), now).other,
    ).toEqual({ text: "do 500 zł" });
  });

  it("takes the publication day of news", () => {
    const publishedAt = at("2026-12-28", "10:00");
    expect(headlineOf(entry({ type: "news", publishedAt }), now).big).toEqual({
      text: "28 gru",
      dateTime: new Date(publishedAt).toISOString(),
    });
  });
});

describe("dateBadge", () => {
  const now = at("2027-01-02");
  const event = (from: string, to?: string) =>
    dateBadge(
      entry({
        type: "event",
        startsAt: at(from),
        endsAt: to === undefined ? undefined : at(to, "", "end"),
      }),
      now,
    );

  it("says from when an event has a start or ends the same day", () => {
    const badge = { caption: "Od", parts: [{ day: "8", month: "sty" }] };
    expect(event("2027-01-08")).toEqual(badge);
    expect(event("2027-01-08", "2027-01-08")).toEqual(badge);
  });

  it("draws a range within a month as one part, across months as two", () => {
    expect(event("2027-01-23", "2027-01-25")).toEqual({
      caption: "Od–do",
      parts: [{ day: "23–25", month: "sty" }],
    });
    expect(event("2027-01-28", "2027-02-03")).toEqual({
      caption: "Od–do",
      parts: [
        { day: "28", month: "sty" },
        { day: "3", month: "lut" },
      ],
    });
  });

  it("keeps the year of a far date with the month", () => {
    expect(event("2027-12-05")?.parts).toEqual([
      { day: "5", month: "gru 2027" },
    ]);
  });

  it("says until for a deadline", () => {
    expect(
      dateBadge(entry({ deadline: at("2027-01-18", "", "end") }), now),
    ).toEqual({ caption: "Do", parts: [{ day: "18", month: "sty" }] });
  });

  it("shows the publication day of news, whatever its other dates", () => {
    expect(
      dateBadge(
        entry({
          type: "news",
          publishedAt: at("2026-12-28", "10:00"),
          deadline: at("2027-01-18", "", "end"),
        }),
        now,
      ),
    ).toEqual({ caption: "Z dnia", parts: [{ day: "28", month: "gru" }] });
  });

  it("has nothing to draw without a date", () => {
    expect(dateBadge(entry({}), now)).toBeNull();
  });
});

describe("placeOf", () => {
  it.each([
    [{ location: "Łódź" }, "Łódź"],
    [{ isOnline: true }, "Online"],
    [{ location: "Łódź", isOnline: true }, "Łódź (także online)"],
    [{}, undefined],
  ])("reads %j", (fields, place) => {
    expect(placeOf(entry(fields))).toBe(place);
  });
});
