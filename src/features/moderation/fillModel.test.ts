import { describe, expect, it } from "vitest";
import { EMPTY_VALUES, toEntryFields } from "./entryFormModel";
import {
  confirmDoubt,
  editFill,
  fillableUnits,
  fillEmpty,
  isEmpty,
  isTouched,
  newFill,
  noteFor,
  receiveResult,
  suggestedValues,
  unitsToCheck,
  unitsToComplete,
  type FillResult,
  type FormFill,
} from "./fillModel";

const OWN_URL = "https://example.org/own";
const OTHER_URL = "https://example.org/found";

const result = (
  fields: FillResult["fields"],
  doubts: FillResult["doubts"] = [],
  at = 1,
): FillResult => ({ at, fields, doubts });

const EVENT: FillResult["fields"] = {
  type: "event",
  title: "Spotkanie",
  summary: "Krótko o spotkaniu",
  organizer: "Klub Przykładowy",
  location: "Sala przykładowa",
  url: OTHER_URL,
  start: { date: "2027-05-10", time: "18:00" },
  end: { date: "2027-05-11", time: "20:00" },
};

const opened = (fields = EVENT, doubts: FillResult["doubts"] = []) =>
  receiveResult(newFill(), result(fields, doubts));

const later = (fields: FillResult["fields"]) => result(fields, [], 2);

describe("suggestion to form values", () => {
  it("writes every field the way the inputs hold it", () => {
    const values = suggestedValues({
      ...EVENT,
      isOnline: true,
      tags: ["ai", "łódź"],
      stages: ["scale", "idea"],
      cost: "free",
      amountText: "do 500 zł",
      amountMaxPln: 500,
      deadline: { date: "2027-05-01" },
    });

    expect(values).toStrictEqual({
      ...EMPTY_VALUES,
      type: "event",
      title: "Spotkanie",
      summary: "Krótko o spotkaniu",
      organizer: "Klub Przykładowy",
      location: "Sala przykładowa",
      url: OTHER_URL,
      isOnline: true,
      tags: "ai, łódź",
      stages: ["idea", "scale"],
      cost: "free",
      amountText: "do 500 zł",
      amountMaxPln: "500",
      startDate: "2027-05-10",
      startTime: "18:00",
      endDate: "2027-05-11",
      endTime: "20:00",
      deadlineDate: "2027-05-01",
      deadlineTime: "",
    });
  });

  it("puts a one-line field on one line and keeps the summary's lines", () => {
    const values = suggestedValues({
      title: "Nabór \r\n wiosenny",
      summary: "Pierwsza.\nDruga.",
    });

    expect(values.title).toBe("Nabór wiosenny");
    expect(values.summary).toBe("Pierwsza.\nDruga.");
  });

  it.each([
    ["a day that does not exist", { date: "2027-02-30" }, "", ""],
    ["a date in another format", { date: "16.01.2027" }, "", ""],
    ["a year the form refuses", { date: "2101-01-01" }, "", ""],
    ["no such time", { date: "2027-01-16", time: "25:00" }, "2027-01-16", ""],
    [
      "the hour the clocks skip",
      { date: "2027-03-28", time: "02:30" },
      "2027-03-28",
      "02:30",
    ],
  ])("never holds a date the input cannot show: %s", (_, start, date, time) => {
    const values = suggestedValues({ start });

    expect([values.startDate, values.startTime]).toStrictEqual([date, time]);
  });

  it("reports a refused date as missing and ignores its doubt", () => {
    const form = opened({ type: "event", start: { date: "2027-02-30" } }, [
      { field: "start", reason: "not_in_source" },
    ]);

    expect(noteFor(form, "start")).toStrictEqual({ kind: "missing" });
    expect(form.values.startDate).toBe("");
  });

  it("drops a link the server would refuse", () => {
    expect(suggestedValues({ url: "http://example.org" }).url).toBe("");
  });

  it("gives a form that the entry rules accept", () => {
    const checked = toEntryFields(opened().values, {
      sponsoring: false,
      noCrosspostLocked: false,
    });

    expect(checked.ok).toBe(true);
  });
});

describe("1: opened when already filled", () => {
  it("starts with the suggested values and counts them", () => {
    const form = opened();

    expect(form.values).toMatchObject({
      title: "Spotkanie",
      startDate: "2027-05-10",
      endDate: "2027-05-11",
      endImplied: false,
    });
    expect(form.filledCount).toBe(8);
    expect(form.takenAt).toBe(1);
  });

  it("applies the date-only rule once", () => {
    const form = opened({ type: "event", start: { date: "2027-05-10" } });

    expect(form.values).toMatchObject({
      endDate: "2027-05-10",
      endImplied: true,
    });
    expect(noteFor(form, "end")).toStrictEqual({ kind: "implied" });
  });
});

describe("2: a result arrives and nothing was changed", () => {
  it("takes it", () => {
    expect(receiveResult(newFill(), result(EVENT)).values.title).toBe(
      "Spotkanie",
    );
  });

  it("replaces what an earlier result put in", () => {
    const form = receiveResult(
      opened(EVENT, [{ field: "title", reason: "unsure" }]),
      later({ type: "konkurs", title: "Konkurs" }),
    );

    expect(form.values).toStrictEqual({
      ...EMPTY_VALUES,
      type: "konkurs",
      title: "Konkurs",
    });
    expect(noteFor(form, "title")).toStrictEqual({ kind: "ai" });
    expect(noteFor(form, "organizer")).toStrictEqual({ kind: "missing" });
    expect(form.filledCount).toBe(2);
  });

  it("does nothing for the result it already holds", () => {
    const form = opened();

    expect(receiveResult(form, result({ title: "Inny" }))).toBe(form);
  });
});

describe("3: a result arrives after a change", () => {
  const typed = editFill(newFill(), { title: "Mój tytuł" });

  it("changes nothing and adds no note", () => {
    const form = receiveResult(
      typed,
      result(EVENT, [{ field: "summary", reason: "unsure" }]),
    );

    expect(form).toBe(typed);
    expect(noteFor(form, "summary")).toBeNull();
    expect(noteFor(form, "deadline")).toBeNull();
    expect(unitsToCheck(form)).toStrictEqual([]);
    expect(unitsToComplete(form)).toStrictEqual([]);
  });

  it("fills only the empty and unchanged fields on request", () => {
    const form = fillEmpty(typed, result(EVENT));

    expect(form.values).toMatchObject({
      title: "Mój tytuł",
      summary: "Krótko o spotkaniu",
      startDate: "2027-05-10",
    });
    expect(noteFor(form, "title")).toBeNull();
    expect(noteFor(form, "summary")).toStrictEqual({ kind: "ai" });
    expect(form.filledCount).toBe(7);
  });

  it("does not replace a value an earlier result put in", () => {
    const first = opened({ title: "Spotkanie" });
    const edited = editFill(first, { body: "Treść" });
    const next = later({ title: "Inny", summary: "Opis" });

    expect(receiveResult(edited, next)).toBe(edited);
    const form = fillEmpty(edited, next);
    expect(form.values).toMatchObject({
      title: "Spotkanie",
      summary: "Opis",
      body: "Treść",
    });
  });

  it("leaves the form it was given as it was", () => {
    const form = opened();
    const marks = { ...form.marks };

    editFill(form, { title: "a" });

    expect(form.marks).toStrictEqual(marks);
  });

  it("counts a change that was typed back", () => {
    const back = editFill(editFill(newFill(), { title: "a" }), { title: "" });

    expect(receiveResult(back, result(EVENT))).toBe(back);
    expect(fillEmpty(back, result(EVENT)).values.title).toBe("");
  });

  it.each([
    ["a date without its time", { startDate: "2027-09-01" }],
    ["a time without its date", { startTime: "09:00" }],
  ])("keeps a date and its time together: %s", (_, patch) => {
    const form = fillEmpty(editFill(newFill(), patch), result(EVENT));

    expect(form.values).toMatchObject({
      startDate: "",
      startTime: "",
      ...patch,
    });
    expect(noteFor(form, "start")).toBeNull();
  });
});

describe("4: what counts as changed", () => {
  it("leaves a field the person emptied, and gives it no note", () => {
    const emptied = editFill(opened(), { organizer: "" });

    const form = fillEmpty(emptied, later({ organizer: "Inny klub" }));

    expect(isEmpty(form.values, "organizer")).toBe(true);
    expect(isTouched(form, "organizer")).toBe(true);
    expect(noteFor(form, "organizer")).toBeNull();
    expect(unitsToComplete(form)).not.toContain("organizer");
  });

  it("keeps a confirmed value and does not bring its doubt back", () => {
    const doubted = opened(EVENT, [{ field: "title", reason: "unsure" }]);
    const confirmed = confirmDoubt(doubted, "title");

    expect(confirmed.values).toBe(doubted.values);
    expect(noteFor(confirmed, "title")).toStrictEqual({ kind: "confirmed" });
    expect(unitsToCheck(confirmed)).toStrictEqual([]);

    const next = result(
      { title: "Inny" },
      [{ field: "title", reason: "unsure" }],
      2,
    );
    expect(receiveResult(confirmed, next)).toBe(confirmed);
    const filled = fillEmpty(confirmed, next);
    expect(filled.values.title).toBe("Spotkanie");
    expect(noteFor(filled, "title")).toStrictEqual({ kind: "confirmed" });
  });

  it("confirms nothing where there is no doubt", () => {
    const form = opened();

    expect(confirmDoubt(form, "title")).toBe(form);
    expect(confirmDoubt(form, "deadline")).toBe(form);
  });

  it("removes the note of a field that is edited after confirming", () => {
    const confirmed = confirmDoubt(
      opened(EVENT, [{ field: "start", reason: "year_added" }]),
      "start",
    );

    const form = editFill(confirmed, { startTime: "19:00" });

    expect(noteFor(form, "start")).toBeNull();
    expect(noteFor(form, "title")).toStrictEqual({ kind: "ai" });
  });

  it.each(["startDate", "startTime"])(
    "counts a half-typed %s at the moment of filling, and from then on",
    (name) => {
      const incomplete = { [name]: "Uzupełnij do końca." };

      expect(fillableUnits(newFill(), result(EVENT), incomplete)).not.toContain(
        "start",
      );
      const held = receiveResult(newFill(), result(EVENT), incomplete);
      expect(held.values).toStrictEqual(EMPTY_VALUES);
      expect(held.takenAt).toBeNull();

      const form = fillEmpty(held, result(EVENT));
      expect(form.values).toMatchObject({ startDate: "", startTime: "" });
      expect(form.values.title).toBe("Spotkanie");
    },
  );

  it("skips a date that is half-typed when the button is used", () => {
    const form = fillEmpty(
      editFill(newFill(), { title: "Mój" }),
      result({ ...EVENT, deadline: { date: "2027-05-01" } }),
      { deadlineDate: "Uzupełnij datę do końca." },
    );

    expect(isTouched(form, "deadline")).toBe(true);
    expect(form.values.deadlineDate).toBe("");
  });
});

describe("5: an end added by the date-only rule", () => {
  const dated = editFill(editFill(newFill(), { type: "event" }), {
    startDate: "2027-05-10",
  });

  it("is replaced by the suggested end", () => {
    expect(dated.values.endImplied).toBe(true);

    const form = fillEmpty(dated, result(EVENT));

    expect(form.values).toMatchObject({
      endDate: "2027-05-11",
      endTime: "20:00",
      endImplied: false,
    });
    expect(noteFor(form, "end")).toStrictEqual({ kind: "ai" });
  });

  it("stays, with its note, when none is suggested", () => {
    const form = fillEmpty(dated, result({ title: "Spotkanie" }));

    expect(form.values).toMatchObject({
      endDate: "2027-05-10",
      endImplied: true,
    });
    expect(noteFor(form, "end")).toStrictEqual({ kind: "implied" });
  });

  it("has no note in a form no result touched", () => {
    expect(noteFor(dated, "end")).toBeNull();
  });

  it("does not come back once the person emptied it", () => {
    const emptied = editFill(editFill(newFill(), { startDate: "2027-05-10" }), {
      endDate: "",
    });

    const form = fillEmpty(emptied, result({ type: "event" }));

    expect(form.values).toMatchObject({ type: "event", endDate: "" });
  });

  it("is added when the result brings the type to a typed start", () => {
    const form = fillEmpty(
      editFill(newFill(), { startDate: "2027-05-10" }),
      result({ type: "event" }),
    );

    expect(form.values).toMatchObject({
      endDate: "2027-05-10",
      endImplied: true,
    });
  });
});

describe("6: the link", () => {
  it("keeps the item's own link, without a note", () => {
    const form = receiveResult(newFill(OWN_URL), result(EVENT));

    expect(form.values.url).toBe(OWN_URL);
    expect(noteFor(form, "url")).toBeNull();
  });

  it("keeps it when a later result replaces the rest", () => {
    const form = receiveResult(
      receiveResult(newFill(OWN_URL), result(EVENT)),
      later({ url: OTHER_URL }),
    );

    expect(form.values.url).toBe(OWN_URL);
  });

  it("takes the suggested one when the item's own is not allowed", () => {
    const form = receiveResult(newFill("http://example.org"), result(EVENT));

    expect(form.values.url).toBe(OTHER_URL);
  });
});

describe("8: notes belong to the values in the form", () => {
  it("shows the doubt with its quote", () => {
    const form = opened(EVENT, [
      { field: "start", reason: "year_added", quote: "10 maja" },
    ]);

    expect(noteFor(form, "start")).toStrictEqual({
      kind: "doubt",
      reason: "year_added",
      quote: "10 maja",
    });
  });

  it("lists doubts and gaps in the order of the form", () => {
    const form = opened({ type: "event", title: "Spotkanie", tags: ["ai"] }, [
      { field: "tags", reason: "unsure" },
      { field: "title", reason: "shortened" },
    ]);

    expect(unitsToCheck(form)).toStrictEqual(["title", "tags"]);
    expect(unitsToComplete(form)).toStrictEqual([
      "summary",
      "organizer",
      "location",
      "url",
      "start",
    ]);
  });

  it("adds no note for a field that already had a value", () => {
    const typed = editFill(newFill(), { summary: "Moje" });

    const form = fillEmpty(
      typed,
      result({ summary: "Inne" }, [{ field: "summary", reason: "unsure" }]),
    );

    expect(noteFor(form, "summary")).toBeNull();
  });
});

describe("filling again", () => {
  it("fills the online box, which is off until then", () => {
    expect(opened({ isOnline: true }).values.isOnline).toBe(true);
  });

  it("does nothing for the result it already holds", () => {
    const form = opened();

    expect(fillEmpty(form, result(EVENT))).toBe(form);
  });

  it("adds the end when the start arrives for a typed type", () => {
    const form = fillEmpty(
      editFill(newFill(), { type: "event" }),
      result({ start: { date: "2027-05-10" } }),
    );

    expect(form.values).toMatchObject({
      endDate: "2027-05-10",
      endImplied: true,
    });
  });
});

describe("a conflict between the dates", () => {
  const BOTH: FillResult["doubts"] = [
    { field: "start", reason: "conflict", quote: "11 maja" },
    { field: "end", reason: "conflict", quote: "10 maja" },
  ];
  const conflicting = () => opened(EVENT, BOTH);
  const reasonOf = (form: FormFill, unit: "start" | "end") => {
    const note = noteFor(form, unit);
    return note?.kind === "doubt" ? note.reason : note?.kind;
  };
  const SIDES = [
    ["start", "end", { startDate: "2027-05-09" }],
    ["end", "start", { endDate: "2027-05-12" }],
  ] as const;

  it("is said of both while both are the model's", () => {
    const form = conflicting();

    expect(reasonOf(form, "start")).toBe("conflict");
    expect(reasonOf(form, "end")).toBe("conflict");
  });

  it.each(SIDES)(
    "turns into plain doubt once the %s is edited",
    (edited, other, patch) => {
      const form = editFill(conflicting(), patch);

      expect(noteFor(form, edited)).toBeNull();
      expect(noteFor(form, other)).toStrictEqual({
        kind: "doubt",
        reason: "unsure",
      });
    },
  );

  it.each(SIDES)(
    "is not said when the %s is the person's own",
    (typed, other, patch) => {
      const form = fillEmpty(editFill(newFill(), patch), result(EVENT, BOTH));

      expect(noteFor(form, typed)).toBeNull();
      expect(reasonOf(form, other)).toBe("unsure");
    },
  );

  it.each(SIDES)(
    "stays on the other date when the %s is confirmed",
    (confirmed, other, patch) => {
      const form = confirmDoubt(conflicting(), confirmed);

      expect(reasonOf(form, other)).toBe("conflict");
      expect(reasonOf(editFill(form, patch), other)).toBe("unsure");
    },
  );

  it("stays when filling again touches neither date", () => {
    const edited = editFill(conflicting(), { body: "Treść" });

    const form = fillEmpty(edited, later({ cost: "free" }));

    expect(reasonOf(form, "start")).toBe("conflict");
    expect(reasonOf(form, "end")).toBe("conflict");
  });

  it("leaves another doubt as it was", () => {
    const form = editFill(
      opened(EVENT, [{ field: "end", reason: "year_added" }]),
      { startDate: "2027-05-09" },
    );

    expect(reasonOf(form, "end")).toBe("year_added");
  });
});

describe("what is missing", () => {
  const gaps = (form: FormFill) => unitsToComplete(form);
  const ALWAYS = ["title", "summary", "organizer"];

  it.each([
    ["no type", undefined, ["type", ...ALWAYS, "url"]],
    ["event", "event", [...ALWAYS, "location", "url", "start"]],
    ["szkolenie", "szkolenie", [...ALWAYS, "location", "url", "start"]],
    ["hackathon", "hackathon", [...ALWAYS, "location", "url", "start"]],
    ["dofinansowanie", "dofinansowanie", [...ALWAYS, "url", "deadline"]],
    ["konkurs", "konkurs", [...ALWAYS, "url", "deadline"]],
    ["ogloszenie", "ogloszenie", [...ALWAYS, "url", "deadline"]],
    ["news", "news", [...ALWAYS, "url"]],
  ] as const)("depends on the type: %s", (_, type, expected) => {
    expect(gaps(opened({ type }))).toStrictEqual(expected);
  });

  it("follows a change of type and the online box", () => {
    const form = opened({ type: "konkurs" });

    const event = editFill(form, { type: "event" });
    expect(gaps(event)).toContain("start");
    expect(gaps(event)).not.toContain("deadline");

    const online = editFill(event, { isOnline: true });
    expect(gaps(online)).not.toContain("location");
  });

  it("gives no note to a field the person typed in and cleared", () => {
    const typed = editFill(opened({ type: "konkurs" }), { title: "a" });

    expect(noteFor(editFill(typed, { title: "" }), "title")).toBeNull();
  });

  it("gives no note to the item's own link", () => {
    const form = receiveResult(newFill(OWN_URL), result({ title: "Nabór" }));

    expect(noteFor(form, "url")).toBeNull();
  });

  it("says nothing before a result is taken", () => {
    expect(gaps(newFill())).toStrictEqual([]);
  });
});
