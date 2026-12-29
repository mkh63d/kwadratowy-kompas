import { describe, expect, it } from "vitest";
import { fromWarsawInput, type DateBoundary } from "../../lib/dates";
import { amountOf, labelsOf, mainDate } from "./cardData";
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
