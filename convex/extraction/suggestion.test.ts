import { describe, expect, it } from "vitest";
import { EntryExtraction } from "../ai/schemas/entryExtraction";
import type { DoubtReason } from "../lib/enums";
import { toSuggestion } from "./suggestion";

type ReplyDate = NonNullable<EntryExtraction["startsAt"]>;

const DEC_28 = Date.UTC(2026, 11, 28, 12);
const JAN_5 = Date.UTC(2027, 0, 5, 12);
const FEB_10 = Date.UTC(2027, 1, 10, 12);

const EMPTY: EntryExtraction = {
  relevant: true,
  confidence: 0.9,
  type: null,
  title: null,
  summary: null,
  organizer: null,
  location: null,
  url: null,
  amountText: null,
  isOnline: null,
  tags: [],
  stages: [],
  amountMaxPln: null,
  cost: null,
  startsAt: null,
  endsAt: null,
  deadline: null,
  unsure: [],
};

const suggest = (
  reply: Partial<EntryExtraction>,
  text = "",
  referenceAt = DEC_28,
) => toSuggestion({ ...EMPTY, ...reply }, { text, referenceAt });

const date = (
  quote: string,
  day: number,
  month: number,
  { time = null, year = null }: Partial<ReplyDate> = {},
): ReplyDate => ({ year, month, day, time, quote });

type Outcome = string | null;

function outcome(
  result: ReturnType<typeof toSuggestion>,
  field: "start" | "end" | "deadline",
): Outcome {
  const moment = result.fields[field];
  if (!moment) return null;
  const reason = result.doubts.find((doubt) => doubt.field === field)?.reason;
  return [moment.date, moment.time, reason].filter(Boolean).join(" ");
}

const reasonOf = (
  result: ReturnType<typeof toSuggestion>,
  field: string,
): DoubtReason | undefined =>
  result.doubts.find((doubt) => doubt.field === field)?.reason;

function single(
  quote: string,
  day: number,
  month: number,
  parts: Partial<ReplyDate> & { text?: string; postedAt?: number } = {},
): Outcome {
  const { text = quote, postedAt = DEC_28, ...rest } = parts;
  return outcome(
    suggest({ deadline: date(quote, day, month, rest) }, text, postedAt),
    "deadline",
  );
}

describe("a single date", () => {
  it.each<
    [string, number, number, Parameters<typeof single>[3], string | null]
  >([
    [
      "16 stycznia o 17:00",
      16,
      1,
      { time: "17:00" },
      "2027-01-16 17:00 year_added",
    ],
    ["do 31 marca 2027 r.", 31, 3, {}, "2027-03-31"],
    [
      "do 16 stycznia",
      16,
      1,
      { text: "Edycja 2026. Nabór do 16 stycznia." },
      "2027-01-16 year_added",
    ],
    ["20 grudnia", 20, 12, { postedAt: JAN_5 }, "2026-12-20 year_added"],
    ["16 stycznia 2027", 16, 2, {}, "2027-02-16 not_in_source"],
    ["16 stycznia 2031", 16, 2, {}, "2027-02-16 not_in_source"],
    ["16 stycznia 2027", 6, 1, {}, "2027-01-06 not_in_source"],
    ["16 stycznia 2027", 1, 1, {}, "2027-01-01 not_in_source"],
    ["16 stycznia 2027", 20, 1, {}, "2027-01-20 not_in_source"],
    [
      "do 23 stycznia 2027",
      23,
      1,
      { time: "23:59" },
      "2027-01-23 23:59 not_in_source",
    ],
    [
      "16 stycznia 2027, 17.30",
      16,
      1,
      { time: "17:00" },
      "2027-01-16 17:00 not_in_source",
    ],
    [
      "od 10 do 12 lutego 2027",
      10,
      2,
      { time: "12:00" },
      "2027-02-10 12:00 not_in_source",
    ],
    [
      "od 10 do 12 lutego 2027",
      12,
      2,
      { time: "10:00" },
      "2027-02-12 10:00 not_in_source",
    ],
    [
      "16–18 stycznia 2027",
      16,
      1,
      { time: "18:00" },
      "2027-01-16 18:00 not_in_source",
    ],
    ["godz. 10, 20 stycznia 2027", 10, 1, {}, "2027-01-10 not_in_source"],
    ["edycja 2026, nabór do 16 stycznia", 16, 1, {}, "2027-01-16 year_added"],
    ["17:15, 20 stycznia 2027", 15, 1, {}, "2027-01-15 not_in_source"],
    ["17.15, 20 stycznia 2027", 15, 1, {}, "2027-01-15 not_in_source"],
    [
      "od godz. 9 do 17, 20 stycznia 2027",
      17,
      1,
      {},
      "2027-01-17 not_in_source",
    ],
    ["2027-01-16", 16, 1, {}, "2027-01-16"],
    [
      "16 stycznia 2027 o godzinie 17",
      16,
      1,
      { time: "17:00" },
      "2027-01-16 17:00",
    ],
    ["16 stycznia 2026 … 16 stycznia 2027", 16, 1, {}, "2027-01-16 year_added"],
  ])("%s, day %i, month %i, %o", (quote, day, month, parts, expected) => {
    expect(single(quote, day, month, parts)).toBe(expected);
  });

  it.each([2025, 2031])("ignores the year %i proposed by the model", (year) => {
    expect(single("16 stycznia 2027", 16, 1, { year })).toBe("2027-01-16");
    expect(single("16 stycznia", 16, 1, { year })).toBe(
      "2027-01-16 year_added",
    );
  });

  it.each([
    [0, 1],
    [31, 4],
    [30, 2],
    [16, 13],
    [16, 0],
    [16.5, 1],
    [16, 1.5],
    [NaN, 1],
    [-1, 1],
    [1e300, 1],
  ])("makes day %d, month %d a gap", (day, month) => {
    expect(suggest({ deadline: date("16 stycznia", day, month) })).toEqual({
      fields: {},
      doubts: [],
    });
  });

  it.each([
    ["29 lutego", DEC_28, null],
    ["29 lutego", Date.UTC(2027, 11, 28), "2028-02-29 year_added"],
    ["29 lutego 2028", DEC_28, "2028-02-29"],
    ["29 lutego 2027", DEC_28, null],
  ])("reads %s posted at %d", (quote, postedAt, expected) => {
    expect(single(quote, 29, 2, { postedAt })).toBe(expected);
  });

  it.each([
    [Date.UTC(2027, 0, 15, 23, 59), "2026-12-16 year_added"],
    [Date.UTC(2027, 0, 16), "2027-12-16 year_added"],
  ])("goes at most 30 days back from %d", (postedAt, expected) => {
    expect(single("16 grudnia", 16, 12, { postedAt })).toBe(expected);
  });

  it.each([NaN, Infinity, 0, 1e300])(
    "leaves a gap when the reference time %d gives no year",
    (postedAt) => {
      expect(single("16 stycznia", 16, 1, { postedAt })).toBeNull();
    },
  );

  it.each([
    "styczeń stycznia styczniowi styczniem styczniu sty",
    "luty lutego lutemu lutym lut",
    "marzec marca marcowi marcem marcu mar",
    "kwiecień kwietnia kwietniowi kwietniem kwietniu kwi",
    "maj maja majowi majem maju",
    "czerwiec czerwca czerwcowi czerwcem czerwcu cze",
    "lipiec lipca lipcowi lipcem lipcu lip",
    "sierpień sierpnia sierpniowi sierpniem sierpniu sie",
    "wrzesień września wrześniowi wrześniem wrześniu wrz wrzesnia",
    "październik października październikowi październikiem październiku paź pazdziernika",
    "listopad listopada listopadowi listopadem listopadzie lis",
    "grudzień grudnia grudniowi grudniem grudniu gru",
  ])("knows every form of a month: %s", (forms) => {
    const months = forms.split(" ").map((form) => {
      const quote = `7 ${form.toUpperCase()} 2027`;
      return Array.from({ length: 12 }, (_, index) => index + 1).filter(
        (month) => !single(quote, 7, month)?.endsWith("not_in_source"),
      );
    });

    expect(new Set(months.map(String)).size).toBe(1);
    expect(months[0]).toHaveLength(1);
  });

  it.each([
    ["16.01.2027", 16, "2027-01-16"],
    ["16/1/2027", 16, "2027-01-16"],
    ["16/1", 16, "2027-01-16 year_added"],
    ["16.01", 16, "2027-01-16 year_added"],
    ["16.01.27", 16, "2027-01-16 year_added"],
    ["16–18.01.2027", 16, "2027-01-16"],
    ["16–18.01.2027", 18, "2027-01-18"],
    ["16-18.01", 17, "2027-01-17 not_in_source"],
    ["15, 16 i 17 stycznia 2027", 15, "2027-01-15"],
    ["15 oraz 16 stycznia 2027", 15, "2027-01-15"],
    ["5 16 stycznia 2027", 5, "2027-01-05 not_in_source"],
    ["05 stycznia 2027", 5, "2027-01-05"],
    ["16 sty. 2027", 16, "2027-01-16"],
    ["16 stycznia 1999", 16, "2027-01-16 year_added"],
    ["16 stycznia 2101", 16, "2027-01-16 year_added"],
    ["16 stycznia 2000 zł nagrody", 16, "2027-01-16 year_added"],
    ["godz. 9–17, 20 stycznia 2027", 17, "2027-01-17 not_in_source"],
    ["w godz. od 9 do 17, 20 stycznia 2027", 17, "2027-01-17 not_in_source"],
    ["w godzinach 9-17, 20 stycznia 2027", 17, "2027-01-17 not_in_source"],
    ["o 10, 20 stycznia 2027", 10, "2027-01-10 not_in_source"],
    ["godz. 9 do 17 stycznia 2027", 17, "2027-01-17"],
    ["godz. 9 do 17.01.2027", 17, "2027-01-17"],
    ["godz. 9–17.01.2027", 9, "2027-01-09 not_in_source"],
    ["5, 18.01.2027", 5, "2027-01-05 not_in_source"],
    ["od 16 do 18.01.2027", 16, "2027-01-16 not_in_source"],
    ["o 16.01.2027", 16, "2027-01-16 not_in_source"],
    ["o 16 stycznia 2027", 16, "2027-01-16 not_in_source"],
    ["10.00–12.00, 20 stycznia 2027", 12, "2027-01-12 not_in_source"],
    ["covid19 stycznia 2027", 19, "2027-01-19 not_in_source"],
    ["10 000 zł, 20 stycznia 2027", 10, "2027-01-10 not_in_source"],
    ["w najbliższy piątek", 16, "2027-01-16 not_in_source"],
    ["", 16, "2027-01-16 not_in_source"],
  ])("%s, day %i in January", (quote, day, expected) => {
    expect(single(quote, day, 1)).toBe(expected);
  });

  it.each([
    ["16 stycznia 2027, 17.30", "17:30", true],
    ["16 stycznia 2027 od 9 do 17", "09:00", true],
    ["16 stycznia 2027 od 9", "09:00", true],
    ["16 stycznia 2027 do 17", "17:00", true],
    ["16 stycznia 2027, 9 do 17", "09:00", true],
    ["16 stycznia 2027, 17–19", "19:00", true],
    ["16.01.2027, 16.01–18", "18:00", false],
    ["16 stycznia 2027 od 9 do 17", "17:00", true],
    ["16 stycznia 2027, godz. 17–19", "19:00", true],
    ["16 stycznia 2027, 17–19", "17:00", true],
    ["16 stycznia 2027, 9–17.30", "09:00", true],
    ["16 stycznia 2027 godz.17", "17:00", true],
    ["16 stycznia 2027, 17", "17:00", false],
    ["16.01.2027", "16:01", false],
    ["2027-01-16", "01:00", false],
    ["16 stycznia 2027 o 17", "17:30", false],
    ["16 stycznia 2027 do 15 000 zł", "15:00", false],
  ])("%s: time %s confirmed is %s", (quote, time, confirmed) => {
    expect(single(quote, 16, 1, { time })).toBe(
      `2027-01-16 ${time}${confirmed ? "" : " not_in_source"}`,
    );
  });

  it.each(["24:00", "17:60", "9:00", "17", "", "17:00:00"])(
    "drops the invalid time %j and marks the date",
    (time) => {
      expect(single("16 stycznia 2027 o 9:00, 17", 16, 1, { time })).toBe(
        "2027-01-16 not_in_source",
      );
    },
  );

  it.each([
    ["godziny: 9-17, 20 stycznia 2027", [9, 17]],
    ["godz.: 17, 20 stycznia 2027", [17]],
    ["godz: 17, 20 stycznia 2027", [17]],
    ["godz.: 9 do 17, 20 stycznia 2027", [9, 17]],
    ["godz. ok. 17, 20 stycznia 2027", [17]],
    ["godz. około 17, 20 stycznia 2027", [17]],
    ["ok. 17, 20 stycznia 2027", [17]],
    ["około 17, 20 stycznia 2027", [17]],
    ["po 17, 20 stycznia 2027", [17]],
    ["g. 17, 20 stycznia 2027", [17]],
    ["9:30-17, 20 stycznia 2027", [17]],
    ["od 9.30 do 17, 20 stycznia 2027", [17]],
    ["10:00-12, 20 stycznia 2027", [12]],
    ["10.00-12, 20 stycznia 2027", [12]],
    ["9-17:30, 20 stycznia 2027", [9]],
    ["9:30-17 i 20 stycznia 2027", [17]],
    ["o godz. 9 i 17, 20 stycznia 2027", [9, 17]],
    ["godz. 9, 17, 20 stycznia 2027", [9, 17]],
    ["godz. 9, 12 i 17, 20 stycznia 2027", [9, 12, 17]],
    ["o 10:30 i 12, 20 stycznia 2027", [12]],
    ["godz. 9 i 17 - 20 stycznia 2027", [9, 17]],
    ["9-17 - 16.01.2027", [17]],
  ])("%s: hours %j are not days", (quote, hours) => {
    for (const hour of hours)
      expect(single(quote, hour, 1)).toMatch(/ not_in_source$/);
    const day = quote.includes("16.01") ? 16 : 20;
    expect(single(quote, day, 1)).toBe(`2027-01-${day}`);
  });

  it.each([
    ["9:30-17 stycznia 2027", 17, null],
    ["17:00 - 16-18 stycznia 2027", 16, "17:00"],
    ["17:00 - 16-18.01.2027", 16, "17:00"],
    ["godz. 17, 16-18 stycznia 2027", 16, "17:00"],
    ["godz. 17, 16 i 18 stycznia 2027", 16, "17:00"],
    ["godz. 17, 16.01.2027", 16, "17:00"],
    ["godz. 9, 16-18 stycznia 2027", 16, "09:00"],
    ["godz. 9-17 - 18, 19 stycznia 2027", 18, "17:00"],
    ["godz. 9 i 17 - 16-18 stycznia 2027", 16, "17:00"],
    ["Data i godzina: 16.01.2027, 17:00", 16, "17:00"],
    ["Data i godzina: 15, 16 i 18 stycznia 2027", 16, null],
    ["Godzina: 16 stycznia 2027, 17:00", 16, "17:00"],
    ["g. 16 stycznia 2027", 16, null],
    ["po 16 stycznia 2027", 16, null],
    ["po 16 i 17 stycznia 2027", 16, null],
    ["po 16.01.2027", 16, null],
  ])("%s keeps the day %i with the time %s", (quote, day, time) => {
    expect(single(quote, day, 1, { time })).toBe(
      ["2027-01-" + day, time].filter(Boolean).join(" "),
    );
  });

  it.each([
    ["po 16.01", 16],
    ["Data i godzina: 16.01, 17:00", 16],
    ["godzina: 17:00 - 16.01", 16],
    ["godz. 17, 16.01", 16],
    ["godz. 9 i 17 - 16.01", 16],
    ["o 17, 15, 16 i 17 stycznia", 15],
  ])("%s keeps the day %i without a year", (quote, day) => {
    expect(single(quote, day, 1)).toBe(`2027-01-${day} year_added`);
  });

  it.each([
    ["do 20 osób", "20:00"],
    ["do 20 pln", "20:00"],
    ["do 20 mln", "20:00"],
    ["od 18 os.", "18:00"],
    ["do 20 tys. zł", "20:00"],
    ["do 20 tyś. zł", "20:00"],
    ["do 20k zł", "20:00"],
    ["do 20%", "20:00"],
    ["od 18 lat", "18:00"],
    ["od 18+", "18:00"],
    ["od 18 roku życia", "18:00"],
    ["od 16. roku życia", "16:00"],
    ["do 4 osoby", "04:00"],
    ["10-15 osób", "10:00"],
    ["10-15 osób", "15:00"],
    ["ok. 10 – 15 osób", "10:00"],
    ["ok. 20 osób", "20:00"],
    ["od 10 do 15 miejsc", "10:00"],
    ["cena 17.50 zł", "17:50"],
    ["10.50-17.50 zł", "10:50"],
    ["do 20,50 zł", "20:00"],
    ["o 20% taniej", "20:00"],
    ["o 10-15% taniej", "10:00"],
    ["godz. 17, 20 osób", "20:00"],
    ["godz. 17, 10-15 osób", "10:00"],
    ["godz. 17 – 20 miejsc", "20:00"],
    ["17 lub 18", "18:00"],
  ])("%s is not the time %s", (words, time) => {
    expect(single(`16 stycznia 2027, ${words}`, 16, 1, { time })).toBe(
      `2027-01-16 ${time} not_in_source`,
    );
  });

  it.each([
    ["godz.: 17", "17:00"],
    ["godziny: 9-17", "09:00"],
    ["godziny: 9-17", "17:00"],
    ["godz. ok. 17", "17:00"],
    ["godz. ok. 17.10", "17:10"],
    ["godz. 9.10-17.10", "17:10"],
    ["o 17 k. Łodzi", "17:00"],
    ["g. 17", "17:00"],
    ["ok. 17", "17:00"],
    ["około 17", "17:00"],
    ["po 17", "17:00"],
    ["9:30-17", "17:00"],
    ["od 9.30 do 17", "17:00"],
    ["godz. 9 i 17", "17:00"],
    ["godz. 9, 17", "17:00"],
    ["godz. 9, 17, 20 osób", "17:00"],
    ["godz. 9 i 17 – 20 miejsc", "17:00"],
    ["o 17 – 20 miejsc", "17:00"],
    ["po 17 – 20 miejsc", "17:00"],
    ["od 9 do 17 – 20 miejsc", "17:00"],
    ["o 17 Osoby chętne zapraszamy", "17:00"],
    ["od 9 do 17 Miejsca ograniczone", "17:00"],
    ["godz. 17 osób 20", "17:00"],
    ["17:30 zł", "17:30"],
  ])("%s is the time %s", (words, time) => {
    expect(single(`16 stycznia 2027, ${words}`, 16, 1, { time })).toBe(
      `2027-01-16 ${time}`,
    );
  });

  it.each([
    ["31 marca 2050 uczestników", "2027-03-31 year_added"],
    ["31 marca 2050 osób", "2027-03-31 year_added"],
    ["31 marca 2050 miejsc", "2027-03-31 year_added"],
    ["31 marca 2027 osoby zainteresowane", "2027-03-31"],
    ["31 marca 2027 roku", "2027-03-31"],
  ])("reads the year of %s", (quote, expected) => {
    expect(single(quote, 31, 3)).toBe(expected);
  });

  it.each([
    ["16 list. 2027", 11],
    ["16 sier. 2027", 8],
    ["16 czer. 2027", 6],
    ["16 marz. 2027", 3],
    ["16 wrzes 2027", 9],
    ["16.12.2027", 12],
  ])("knows the month in %s", (quote, month) => {
    expect(single(quote, 16, month)).not.toMatch(/ /);
  });

  it.each([
    "16/17 stycznia 2027",
    "10/11 stycznia 2027",
    "16 albo 17 stycznia 2027",
    "16 lub 17 stycznia 2027",
  ])("reads both days of %s", (quote) => {
    const [first, second] = quote.match(/\d+/g)!.map(Number);

    expect(single(quote, first!, 1)).toBe(`2027-01-${first}`);
    expect(single(quote, second!, 1)).toBe(`2027-01-${second}`);
    expect(single(quote, first!, second!) ?? "not_in_source").toMatch(
      /not_in_source$/,
    );
  });

  it("does not take the days of o 16/17 stycznia", () => {
    expect(single("o 16/17 stycznia 2027", 16, 1)).toMatch(/ not_in_source$/);
  });

  it("does not invent a time the reply leaves out", () => {
    expect(single("16 stycznia 2027 o 17:00", 16, 1)).toBe("2027-01-16");
  });
});

describe("a quote against the source", () => {
  it("ignores case and white space", () => {
    const text = "Nabór  do 16\u00a0STYCZNIA\n2027";

    expect(single("do 16 stycznia 2027", 16, 1, { text })).toBe("2027-01-16");
  });

  it("does not depend on how accents are encoded", () => {
    const quote = "Zażółć: 16 września 2027 o 17:00";
    const decomposed = quote.normalize("NFD");

    for (const [reply, text] of [
      [quote, decomposed],
      [decomposed, quote],
      [decomposed, decomposed],
    ] as const)
      expect(single(reply, 16, 9, { text, time: "17:00" })).toBe(
        "2027-09-16 17:00",
      );
  });

  it.each([
    ["not there", "16 stycznia 2027", "Nabór trwa.", 16, null],
    ["cut inside a day", "6 stycznia 2027", "16 stycznia 2027", 6, null],
    [
      "cut inside a time",
      "15, 20 stycznia 2027",
      "17:15, 20 stycznia 2027",
      15,
      null,
    ],
    [
      "cut inside an hour range",
      "17, 20 stycznia 2027",
      "godz. 9–17, 20 stycznia 2027",
      17,
      null,
    ],
    ["cut inside a month", "16.1", "16.12", 16, null],
    [
      "cut before the minutes",
      "16 stycznia 2027 o 17",
      "16 stycznia 2027 o 17:30",
      16,
      "17:00",
    ],
    [
      "cut before the currency",
      "16 stycznia 2000",
      "16 stycznia 2000 zł",
      16,
      null,
    ],
  ])("is not confirmed when %s", (_name, quote, text, day, time) => {
    expect(single(quote, day, 1, { text, time })).toMatch(/ not_in_source$/);
  });

  it("is confirmed from the second day of a pair", () => {
    const text = "Warsztaty 16/17 stycznia 2027";

    expect(single("17 stycznia 2027", 17, 1, { text })).toBe("2027-01-17");
  });

  it("is confirmed by any of its places", () => {
    const text = "godz. 9–17, 20 stycznia 2027. Sesje: 17, 20 stycznia 2027";

    expect(single("17, 20 stycznia 2027", 17, 1, { text })).toBe("2027-01-17");
  });

  it("is stored with a doubt only, trimmed and cut to 200 characters", () => {
    const long = `${"a".repeat(199)}😀`;
    const doubtOf = (quote: string) =>
      suggest({ deadline: date(quote, 16, 1) }, quote).doubts;

    expect(doubtOf("16 stycznia 2027")).toEqual([]);
    expect(doubtOf(" 16 stycznia ")).toEqual([
      { field: "deadline", reason: "year_added", quote: "16 stycznia" },
    ]);
    expect(doubtOf(long)[0]?.quote).toBe("a".repeat(199));
    expect(doubtOf("b".repeat(201))[0]?.quote).toBe("b".repeat(200));
    for (const unusable of ["", "a\ud800b"])
      expect(doubtOf(unusable)).toEqual([
        { field: "deadline", reason: "not_in_source" },
      ]);
  });
});

describe("start and end together", () => {
  type Part = [day: number, month: number, parts?: Partial<ReplyDate>];

  const range = (quote: string, start: Part, end: Part, postedAt = DEC_28) => {
    const result = suggest(
      { startsAt: date(quote, ...start), endsAt: date(quote, ...end) },
      quote,
      postedAt,
    );
    return [outcome(result, "start"), outcome(result, "end")];
  };

  it.each<[string, Part, Part, number, Outcome, Outcome]>([
    [
      "5 stycznia – 20 lutego",
      [5, 1],
      [20, 2],
      FEB_10,
      "2027-01-05 year_added",
      "2027-02-20 year_added",
    ],
    [
      "28 grudnia 2026 – 3 stycznia 2027",
      [28, 12, { year: 2027 }],
      [3, 1],
      DEC_28,
      "2026-12-28",
      "2027-01-03",
    ],
    [
      "28 grudnia – 3 stycznia 2027",
      [28, 12],
      [3, 1],
      DEC_28,
      "2026-12-28 year_added",
      "2027-01-03",
    ],
    [
      "28 grudnia 2026 – 3 stycznia",
      [28, 12],
      [3, 1],
      FEB_10,
      "2026-12-28",
      "2027-01-03 year_added",
    ],
    [
      "od 16 stycznia 2027 godz. 9 do 17 stycznia 2027",
      [16, 1, { time: "09:00" }],
      [17, 1],
      DEC_28,
      "2027-01-16 09:00",
      "2027-01-17",
    ],
    [
      "28 stycznia – 3 lutego",
      [28, 1],
      [3, 2],
      DEC_28,
      "2027-01-28 year_added",
      "2027-02-03 year_added",
    ],
    [
      "16 stycznia",
      [16, 1],
      [16, 1],
      DEC_28,
      "2027-01-16 year_added",
      "2027-01-16 year_added",
    ],
    ["29 lutego – 5 marca 2027", [29, 2], [5, 3], DEC_28, null, "2027-03-05"],
    [
      "28 lutego – 29 lutego 2027",
      [28, 2],
      [29, 2],
      DEC_28,
      "2027-02-28 year_added",
      null,
    ],
  ])("%s", (quote, start, end, postedAt, first, last) => {
    expect(range(quote, start, end, postedAt)).toEqual([first, last]);
  });

  it("lets an end without a year fall on the day of the start", () => {
    const result = suggest(
      {
        startsAt: date("16 stycznia 2025", 16, 1),
        endsAt: date("16 stycznia", 16, 1),
      },
      "16 stycznia 2025",
    );

    expect(outcome(result, "end")).toBe("2025-01-16 year_added");
  });

  it("chooses the year of a start before New Year without an end", () => {
    const quote = "28 grudnia – 3 stycznia 2027";
    const result = suggest({ startsAt: date(quote, 28, 12) }, quote);

    expect(outcome(result, "start")).toBe("2026-12-28 year_added");
  });

  it.each([
    ["20 stycznia 2027 – 16 stycznia 2027", [20, 1], [16, 1]],
    [
      "16 stycznia 2027 od 17:00 do 9:00",
      [16, 1, { time: "17:00" }],
      [16, 1, { time: "09:00" }],
    ],
  ] satisfies [string, Part, Part][])(
    "keeps both of %s as a conflict",
    (quote, start, end) => {
      const [first, last] = range(quote, start, end);

      expect(first).toMatch(/^2027-01-\S+( \S+)? conflict$/);
      expect(last).toMatch(/^2027-01-16( \S+)? conflict$/);
    },
  );

  it("sees no conflict in one and the same hour", () => {
    const hour: Part = [16, 1, { time: "17:00" }];

    expect(range("16 stycznia 2027 o 17:00", hour, hour)).toEqual([
      "2027-01-16 17:00",
      "2027-01-16 17:00",
    ]);
  });

  it("sees no conflict on one day when a time is missing", () => {
    expect(
      range("16 stycznia 2027 o 17:00", [16, 1, { time: "17:00" }], [16, 1]),
    ).toEqual(["2027-01-16 17:00", "2027-01-16"]);
  });
});

describe("texts", () => {
  it.each([
    ["title", 200],
    ["summary", 400],
    ["organizer", 200],
    ["location", 200],
    ["amountText", 100],
  ] as const)("%s keeps %i characters and cuts at a word", (field, limit) => {
    const full = "ab ".repeat(limit).slice(0, limit - 1) + "x";
    const longer = `${full}yz koniec`;

    expect(suggest({ [field]: `  ${full}\n` }, full)).toEqual({
      fields: { [field]: full },
      doubts: [],
    });
    const result = suggest({ [field]: longer }, longer);
    expect(result.fields[field]).toBe(full.slice(0, full.lastIndexOf(" ")));
    expect(result.doubts).toEqual([{ field, reason: "shortened" }]);
  });

  it("keeps a last word that ends exactly at the limit", () => {
    const title = `${"a".repeat(200)} b`;

    expect(suggest({ title }).fields.title).toBe("a".repeat(200));
  });

  it("cuts one long word without splitting an emoji", () => {
    expect(suggest({ title: `${"a".repeat(199)}😀b` }).fields.title).toBe(
      "a".repeat(199),
    );
  });

  it.each(["", " \n\u00a0", "a\ud800b"])("makes %j a gap", (value) => {
    expect(
      suggest({
        title: value,
        summary: value,
        organizer: value,
        location: value,
        amountText: value,
        tags: [value],
      }),
    ).toEqual({ fields: {}, doubts: [] });
  });
});

describe("url", () => {
  const LINK = "https://example.org/nabor";

  it.each([
    [LINK, `Zapisy: ${LINK}.`, LINK],
    [LINK, `(${LINK})`, LINK],
    [LINK, `„${LINK}”!`, LINK],
    [LINK, `<a href="${LINK}">`, LINK],
    [`${LINK}/`, LINK, LINK],
    [LINK, `${LINK}/`, `${LINK}/`],
    [
      "https://example.org/Nabor",
      "https://EXAMPLE.org/Nabor?!",
      "https://EXAMPLE.org/Nabor",
    ],
    [`${LINK}?id=5`, `${LINK}?id=5`, `${LINK}?id=5`],
    [LINK, `example.org/nabor ${LINK}`, LINK],
  ])("%s in %s is stored as %s", (url, text, stored) => {
    expect(suggest({ url }, text)).toEqual({
      fields: { url: stored },
      doubts: [],
    });
  });

  it.each([
    [LINK, "Zapisy: example.org/nabor."],
    ["example.org/nabor", "Zapisy: example.org/nabor."],
  ])("adds https:// to %s in %s with a doubt", (url, text) => {
    expect(suggest({ url }, text)).toEqual({
      fields: { url: LINK },
      doubts: [{ field: "url", reason: "not_in_source" }],
    });
  });

  it.each([
    ["https://example.org", "https://example.org.pl"],
    [LINK, `${LINK}?id=5`],
    [LINK, `${LINK}//`],
    [LINK, "https://example.org/Nabor"],
    [LINK, "http://example.org/nabor"],
    ["http://example.org/nabor", "http://example.org/nabor"],
    ["http://example.org/nabor", "example.org/nabor"],
    ["http://example.org/nabor", LINK],
    ["example.org/nabor", LINK],
    [LINK, "bez linku"],
    ["nabor", "nabor"],
    ["1.5", "1.5"],
    ["jan@example.org", "jan@example.org"],
    ["https://jan:x@example.org", "https://jan:x@example.org"],
    ["javascript:alert(1)", "javascript:alert(1)"],
    ["https://a\\b.example.org", "https://a\\b.example.org"],
    [`${LINK}/${"a".repeat(2000)}`, `${LINK}/${"a".repeat(2000)}`],
    ["", ""],
    ["https://", "https://"],
    ["https://example.org/\ud800", "https://example.org/"],
  ])("makes %s in %s a gap", (url, text) => {
    expect(suggest({ url }, text)).toEqual({ fields: {}, doubts: [] });
  });
});

describe("amounts", () => {
  it.each([
    ["do 15 000 zł", "Można dostać DO 15\u00a0000 zł.", undefined],
    ["50 tys. zł", "do 50 tys. zł", undefined],
    ["1 000 000 zł", "do 15 000 zł", "not_in_source"],
    ["50 000 zł", "do 150 000 zł", "not_in_source"],
    ["500 zł", "do 1 500 zł", "not_in_source"],
    ["50", "do 50 tys. zł", "not_in_source"],
    ["500 zł", "1 500 zł albo 500 zł", undefined],
    ["10", "10–15 tys. zł", "not_in_source"],
    ["10–15 tys. zł", "10–15 tys. zł", undefined],
  ])("amountText %s in %s", (amountText, text, reason) => {
    const result = suggest({ amountText }, text);

    expect(result.fields.amountText).toBe(amountText);
    expect(reasonOf(result, "amountText")).toBe(reason);
  });

  it("compares the whole amountText, not only the part it keeps", () => {
    const kept = "do 15 000 zł ".repeat(7);
    const amountText = `${kept}i jeszcze więcej`;
    const result = suggest({ amountText }, `${kept}i jeszcze`);

    expect(reasonOf(result, "amountText")).toBe("not_in_source");
  });

  it.each([
    [150_000, "150 000,00 zł", undefined],
    [150_000, "150\u00a0000 zł", undefined],
    [150_000, "150.000 zł", undefined],
    [150_000, "150000zł", undefined],
    [1_000_000, "1 000 000 zł", undefined],
    [500, "w 2027 500 zł", undefined],
    [0, "0 zł", undefined],
    [50_000, "150 000 zł", "not_in_source"],
    [50_000, "50 tys. zł", "not_in_source"],
    [50, "50 tys. zł", "not_in_source"],
    [2, "2 mln zł", "not_in_source"],
    [50, "50k zł", "not_in_source"],
    [50, "50 K PLN", "not_in_source"],
    [2, "2 M zł", "not_in_source"],
    [100, "100 tyś. zł", "not_in_source"],
    [50, "50-tysięczna nagroda", "not_in_source"],
    [10, "10–15 tys. zł", "not_in_source"],
    [10, "od 10 do 15 tys. zł", "not_in_source"],
    [10_000, "10 000 – 15 tys. zł", undefined],
    [10, "10 zł i 15 tys. zł", undefined],
    [10, "10–15 zł", undefined],
    [10, "10, 15 tys. zł", undefined],
    [50, "50 kart", undefined],
    [15_000, "15 000,50 zł", "not_in_source"],
    [1_500, "1,500", "not_in_source"],
    [500, "", "not_in_source"],
  ])("amountMaxPln %d in %s", (amountMaxPln, text, reason) => {
    const result = suggest({ amountMaxPln }, text);

    expect(result.fields.amountMaxPln).toBe(amountMaxPln);
    expect(reasonOf(result, "amountMaxPln")).toBe(reason);
  });

  it.each([-1, 1.5, NaN, Infinity, 2 ** 53])(
    "makes amountMaxPln %d a gap",
    (amountMaxPln) => {
      expect(suggest({ amountMaxPln }, `${amountMaxPln}`)).toEqual({
        fields: {},
        doubts: [],
      });
    },
  );
});

describe("lists and choices", () => {
  it("cleans the tags", () => {
    const tags = [
      "Grant, STARTUP ",
      "grant",
      "",
      " , ",
      "a".repeat(41),
      "b".repeat(40),
    ];

    expect(suggest({ tags }).fields.tags).toEqual([
      "grant",
      "startup",
      "b".repeat(40),
    ]);
  });

  it("keeps the first 10 tags left after cleaning", () => {
    const tags = ["x", "x", ...Array.from({ length: 12 }, (_, n) => `t${n}`)];

    expect(suggest({ tags }).fields.tags).toEqual([
      "x",
      ...Array.from({ length: 9 }, (_, n) => `t${n}`),
    ]);
  });

  it("drops repeated stages", () => {
    expect(suggest({ stages: ["mvp", "idea", "mvp"] }).fields.stages).toEqual([
      "mvp",
      "idea",
    ]);
  });

  it("copies the type and the cost", () => {
    expect(suggest({ type: "konkurs", cost: "free" }).fields).toEqual({
      type: "konkurs",
      cost: "free",
    });
  });

  it.each([
    [true, { isOnline: true }],
    [false, {}],
    [null, {}],
  ])("stores isOnline %s as %o", (isOnline, fields) => {
    expect(suggest({ isOnline }).fields).toEqual(fields);
  });
});

describe("doubts", () => {
  it("adds `unsure` only to a field with a value", () => {
    const quote = "16 stycznia 2027";
    const result = suggest(
      {
        type: "event",
        isOnline: false,
        startsAt: date(quote, 16, 1),
        endsAt: date(quote, 16, 1),
        unsure: ["type", "type", "location", "isOnline", "startsAt", "endsAt"],
      },
      quote,
    );

    expect(result.doubts).toEqual([
      { field: "type", reason: "unsure" },
      { field: "start", reason: "unsure", quote },
      { field: "end", reason: "unsure", quote },
    ]);
  });

  it("ignores unknown names", () => {
    const quote = "16 stycznia 2027";
    const unsure = ["start", "relevant", "sponsored", "__proto__", "toString"];

    expect(
      suggest({ startsAt: date(quote, 16, 1), unsure }, quote).doubts,
    ).toEqual([]);
  });

  it("keeps the most important doubt of a field", () => {
    const text = "do 20 stycznia, od 25 stycznia 2027";
    const unsure = ["startsAt", "endsAt", "deadline", "title", "amountText"];
    const result = suggest(
      {
        title: "a ".repeat(150),
        amountText: "b ".repeat(80),
        startsAt: date("25 stycznia 2027", 25, 1),
        endsAt: date("nie ma tego 20 stycznia 2027", 20, 1),
        deadline: date("do 20 stycznia", 20, 1),
        unsure,
      },
      text,
    );

    expect(result.doubts.map(({ field, reason }) => [field, reason])).toEqual([
      ["title", "shortened"],
      ["amountText", "not_in_source"],
      ["start", "conflict"],
      ["end", "conflict"],
      ["deadline", "year_added"],
    ]);
  });

  it("prefers a missing quote to an added year", () => {
    expect(single("16 stycznia", 16, 1, { text: "Nabór" })).toBe(
      "2027-01-16 not_in_source",
    );
  });
});

describe("whole replies", () => {
  it("turns an all-null reply into nothing", () => {
    expect(suggest({})).toEqual({ fields: {}, doubts: [] });
  });

  it("relies on the schema to refuse confidence 1.2", () => {
    expect(
      EntryExtraction.safeParse({ ...EMPTY, confidence: 1.2 }).success,
    ).toBe(false);
  });

  it("does not depend on relevance", () => {
    expect(
      suggest({ relevant: false, confidence: 0.99, title: "Tytuł" }).fields,
    ).toEqual({ title: "Tytuł" });
  });

  it("ends every invented year, time and link as a doubt or a gap", () => {
    const text = "Warsztaty 16 stycznia. Zapraszamy!";
    const result = suggest(
      {
        startsAt: date("16 stycznia", 16, 1, { year: 2026, time: "17:00" }),
        deadline: date("16 stycznia", 16, 1, { year: 2026 }),
        url: "https://example.org/warsztaty",
      },
      text,
    );

    expect(outcome(result, "start")).toBe("2027-01-16 17:00 not_in_source");
    expect(outcome(result, "deadline")).toBe("2027-01-16 year_added");
    expect(result.fields.url).toBeUndefined();
  });
});

describe("hostile sizes", () => {
  const fill = (piece: string) =>
    piece.repeat(Math.ceil(20_000 / piece.length)).slice(0, 20_000);

  it.each([
    "1, ",
    "1-",
    "1 do ",
    "1.1 ",
    "1.1.",
    "1:",
    "1",
    "100 ",
    ",",
    "i ",
    "o 1 ",
    "o 1-",
    "godz. 1 do 1 stycznia ",
    "1 stycznia ",
    "1 stycznia 2027 ",
    "https://a.b/ ",
    "a.",
    "!",
    " ",
    "a",
    "ok ",
    "godz. ok. ",
    "po 1 i ",
    "9:30-",
    "1/2 maja ",
    "1-1 tys ",
  ])("a text full of %j stays fast", (piece) => {
    const text = fill(piece);
    const quote = text.slice(0, 10_000);
    const startedAt = performance.now();

    suggest(
      {
        title: text,
        url: `https://${text}`,
        amountText: `${text}x`,
        startsAt: date(quote, 1, 1, { time: "02:00" }),
        endsAt: date(`${quote}x`, 1, 1, { time: "01:00" }),
        deadline: date(piece, 1, 1, { time: "02:00" }),
      },
      text,
    );

    expect(performance.now() - startedAt).toBeLessThan(1500);
  });
});
