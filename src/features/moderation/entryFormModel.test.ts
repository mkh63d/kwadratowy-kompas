import { describe, expect, it } from "vitest";
import { fromWarsawInput } from "../../lib/dates";
import {
  applyDateOnlyRule,
  changedFields,
  EMPTY_VALUES,
  endingField,
  isAllowedUrl,
  showsMissingStartHint,
  toEntryFields,
  updateValues,
  type FormValues,
} from "./entryFormModel";

const OPEN = { sponsoring: false, noCrosspostLocked: false };

const filled: FormValues = {
  ...EMPTY_VALUES,
  type: "event",
  title: "Spotkanie",
  summary: "Krótko o spotkaniu",
};

const values = (patch: Partial<FormValues>) => ({ ...filled, ...patch });

function at(date: string, time: string, boundary: "start" | "end" = "start") {
  const parsed = fromWarsawInput({ date, time }, boundary);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.timestamp;
}

function fieldsOf(patch: Partial<FormValues>, options = OPEN) {
  const result = toEntryFields(values(patch), options);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.fields;
}

function errorsOf(patch: Partial<FormValues>) {
  const result = toEntryFields(values(patch), OPEN);
  return result.ok ? {} : result.errors;
}

describe("date-only convention", () => {
  it.each(["event", "szkolenie", "hackathon"] as const)(
    "fills in the end of a %s that starts without a time",
    (type) => {
      const next = updateValues(values({ type }), { startDate: "2027-05-10" });
      expect(next).toMatchObject({ endDate: "2027-05-10", endTime: "" });
    },
  );

  it("treats a typed 00:00 as no time", () => {
    const next = updateValues(values({ startDate: "2027-05-10" }), {
      startTime: "00:00",
    });
    expect(next.endDate).toBe("2027-05-10");
  });

  it("fills in the end when only the type changes to an event", () => {
    const call = values({ type: "konkurs", startDate: "2027-05-10" });
    expect(updateValues(call, { type: "konkurs" }).endDate).toBe("");
    expect(updateValues(call, { type: "event" }).endDate).toBe("2027-05-10");
  });

  it("lets the filled-in end follow the start and go away with a time", () => {
    const first = updateValues(filled, { startDate: "0002-05-10" });
    expect(first.endDate).toBe("");
    const dated = updateValues(first, { startDate: "2027-05-10" });
    const moved = updateValues(dated, { startDate: "2027-05-12" });
    expect(moved.endDate).toBe("2027-05-12");
    expect(updateValues(moved, { startTime: "18:00" }).endDate).toBe("");
    expect(updateValues(moved, { type: "news" }).endDate).toBe("");
  });

  it("keeps an end the person typed", () => {
    const dated = updateValues(filled, { startDate: "2027-05-10" });
    const typed = updateValues(dated, { endDate: "2027-05-14" });
    expect(updateValues(typed, { startDate: "2027-05-11" }).endDate).toBe(
      "2027-05-14",
    );
    const timed = updateValues(dated, { endTime: "20:00" });
    expect(updateValues(timed, { startTime: "10:00" })).toMatchObject({
      endDate: "2027-05-10",
      endTime: "20:00",
    });
  });

  it("fills in the end again on save after it was emptied", () => {
    const dated = updateValues(filled, { startDate: "2027-05-10" });
    const emptied = updateValues(dated, { endDate: "" });
    expect(emptied.endDate).toBe("");
    expect(applyDateOnlyRule(emptied).endDate).toBe("2027-05-10");
  });

  it("sends 00:00 for a start and 23:59 for an end and a deadline", () => {
    const fields = fieldsOf({
      startDate: "2027-05-10",
      endDate: "2027-05-10",
      deadlineDate: "2027-05-09",
    });
    expect(fields).toMatchObject({
      startsAt: at("2027-05-10", "00:00"),
      endsAt: at("2027-05-10", "23:59", "end"),
      deadline: at("2027-05-09", "23:59", "end"),
    });
  });
});

describe("dates the clocks make special", () => {
  it("reports the hour that does not exist on its time field", () => {
    expect(
      errorsOf({ startDate: "2027-03-28", startTime: "02:30" }).startTime,
    ).toBe(
      "Ta godzina nie istnieje: tej nocy zegary przechodzą na czas letni. Wybierz inną.",
    );
  });

  it("takes the earlier of the hour that happens twice", () => {
    const { startsAt } = fieldsOf({
      startDate: "2027-10-31",
      startTime: "02:30",
    });
    expect(new Date(startsAt!).toISOString()).toBe("2027-10-31T00:30:00.000Z");
  });

  it("asks for the date of a time without one and refuses a far year", () => {
    expect(errorsOf({ deadlineTime: "12:00" }).deadlineDate).toBe(
      "Podaj datę.",
    );
    expect(errorsOf({ startDate: "1999-01-01" }).startDate).toMatch(/2000/);
    expect(
      errorsOf({ startDate: "2000-01-01", startTime: "00:00" }).startDate,
    ).toMatch(/2000/);
  });
});

describe("rules of the contract", () => {
  it("points at each missing required field", () => {
    const result = toEntryFields(EMPTY_VALUES, OPEN);
    expect(result).toEqual({
      ok: false,
      errors: {
        type: "Wybierz rodzaj wpisu.",
        title: "Podaj tytuł.",
        summary: "Podaj streszczenie.",
      },
    });
  });

  it("counts characters as Zod does, so emoji are not cut early", () => {
    expect(fieldsOf({ title: "🎉".repeat(200) }).title).toHaveLength(400);
    expect(errorsOf({ title: "🎉".repeat(201) }).title).toBe(
      "Najwyżej 200 znaków.",
    );
  });

  it.each([
    "http://example.org",
    "https://user:pw@example.org",
    "https://example.org/a b",
    "javascript:alert(1)",
  ])("refuses the address %s", (url) => {
    expect(errorsOf({ url }).url).toMatch(/https/);
    expect(isAllowedUrl(url)).toBe(false);
  });

  it("splits tags and limits them", () => {
    expect(fieldsOf({ tags: " AI, , Łódź," }).tags).toEqual(["ai", "łódź"]);
    expect(errorsOf({ tags: "a".repeat(41) }).tags).toMatch(/40/);
    expect(errorsOf({ tags: "a,".repeat(11) }).tags).toMatch(/10 tagów/);
  });

  it.each(["1e3", "-1", "12,50", "9".repeat(30)])(
    "refuses the amount %s",
    (amountMaxPln) => {
      expect(errorsOf({ amountMaxPln }).amountMaxPln).toMatch(/złotych/);
    },
  );

  it("takes an amount with spaces", () => {
    expect(fieldsOf({ amountMaxPln: "10 000" }).amountMaxPln).toBe(10_000);
  });

  it("leaves out what was left empty", () => {
    expect(fieldsOf({ body: "  \n", organizer: " " })).toEqual({
      type: "event",
      title: "Spotkanie",
      summary: "Krótko o spotkaniu",
    });
  });

  it("explains sign-up that ends after the event", () => {
    const sameDay = { startDate: "2027-05-10", startTime: "18:00" };
    expect(
      errorsOf({ ...sameDay, deadlineDate: "2027-05-10" }).deadlineDate,
    ).toMatch(/po rozpoczęciu wydarzenia/);
    expect(
      errorsOf({
        ...sameDay,
        endDate: "2027-05-10",
        endTime: "20:00",
        deadlineDate: "2027-05-10",
      }).deadlineDate,
    ).toBe("Zapisy nie mogą kończyć się po zakończeniu wydarzenia.");
  });

  it("refuses an end before the start", () => {
    expect(
      errorsOf({ startDate: "2027-05-10", endDate: "2027-05-09" }).endDate,
    ).toBe("Koniec nie może być przed początkiem.");
  });

  it("sends the checkboxes only when they may be chosen", () => {
    const ticked = { sponsored: true, noCrosspost: true };
    expect(
      fieldsOf(ticked, { sponsoring: true, noCrosspostLocked: false }),
    ).toMatchObject(ticked);
    const locked = fieldsOf(
      { noCrosspost: true },
      { sponsoring: false, noCrosspostLocked: true },
    );
    expect(locked.noCrosspost).toBeUndefined();
  });

  it("stops a sponsored entry while sponsoring is off", () => {
    expect(errorsOf({ sponsored: true }).sponsored).toBe(
      "Oznaczanie treści sponsorowanych jest teraz wyłączone. Odznacz to pole albo wróć do wpisu później.",
    );
  });

  it.each([
    ["does not exist", { endDate: "2027-03-28", endTime: "02:30" }, {}],
    ["has no date", { endTime: "20:00" }, {}],
    ["is half-typed", {}, { endDate: "Uzupełnij datę do końca." }],
  ])("does not call an end that %s a missing one", (_, patch, incomplete) => {
    const result = toEntryFields(
      values({
        startDate: "2027-03-27",
        startTime: "18:00",
        deadlineDate: "2027-03-27",
        ...patch,
      }),
      { ...OPEN, incomplete },
    );
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.deadlineDate).toBeFalsy();
  });

  it("names the length of an address that is too long", () => {
    const url = `https://example.org/${"a".repeat(2000)}`;
    expect(errorsOf({ url }).url).toBe("Najwyżej 2000 znaków.");
  });

  it("puts a half-typed input before what its empty value leads to", () => {
    const result = toEntryFields(values({ startTime: "10:00" }), {
      ...OPEN,
      incomplete: { startDate: "Uzupełnij datę do końca." },
    });
    expect(!result.ok && result.errors.startDate).toBe(
      "Uzupełnij datę do końca.",
    );
  });
});

describe("helpers", () => {
  it("compares what was typed, not the moment it stands for", () => {
    const initial = values({ startDate: "2027-05-10", stages: ["mvp"] });
    expect(changedFields(initial, { ...initial, endImplied: true })).toEqual(
      [],
    );
    expect(
      changedFields(initial, {
        ...initial,
        startTime: "00:00",
        stages: ["idea", "mvp"],
      }),
    ).toEqual(["stages", "startTime"]);
  });

  it("hints at an event with a deadline and no start", () => {
    const deadlineOnly = values({ deadlineDate: "2027-05-10" });
    expect(showsMissingStartHint(deadlineOnly)).toBe(true);
    expect(showsMissingStartHint({ ...deadlineOnly, type: "konkurs" })).toBe(
      false,
    );
  });

  it("hints at no missing start once an end is typed", () => {
    const deadlineOnly = values({ deadlineDate: "2027-05-10" });
    for (const end of [{ endDate: "2027-05-12" }, { endTime: "20:00" }]) {
      expect(showsMissingStartHint({ ...deadlineOnly, ...end })).toBe(false);
    }
  });

  const all = {
    startDate: "2026-10-01",
    endDate: "2027-01-01",
    deadlineDate: "2026-12-01",
  };

  it.each([
    ["event", all, "endDate"],
    ["event", { ...all, endDate: "" }, "startDate"],
    ["event", { deadlineDate: "2026-12-01" }, "deadlineDate"],
    ["dofinansowanie", all, "deadlineDate"],
    ["konkurs", { ...all, deadlineDate: "" }, "endDate"],
    ["ogloszenie", { ...all, endDate: "" }, "deadlineDate"],
  ] as const)(
    "points at the date that decides the end of a %s %#",
    (type, dates, field) => {
      expect(endingField(values({ type, ...dates }))).toBe(field);
    },
  );
});
