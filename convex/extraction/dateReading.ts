// Works on lexemes and never on one big pattern: the text is untrusted and up to 20 000
// characters long, and a backtracking pattern for "1, 2, 3 … stycznia" would take quadratic time.

const MONTH_NAMES = [
  "styczeń stycznia styczniowi styczniem styczniu sty stycz",
  "luty lutego lutemu lutym lut",
  "marzec marca marcowi marcem marcu mar",
  "kwiecień kwietnia kwietniowi kwietniem kwietniu kwi kwiet",
  "maj maja majowi majem maju",
  "czerwiec czerwca czerwcowi czerwcem czerwcu cze czerw",
  "lipiec lipca lipcowi lipcem lipcu lip",
  "sierpień sierpnia sierpniowi sierpniem sierpniu sie sierp",
  "wrzesień września wrześniowi wrześniem wrześniu wrz wrześ wrzesnia",
  "październik października październikowi październikiem październiku paź paźdz pazdziernika",
  "listopad listopada listopadowi listopadem listopadzie lis",
  "grudzień grudnia grudniowi grudniem grudniu gru grudz",
];

const MONTHS = new Map(
  MONTH_NAMES.flatMap((names, index) =>
    names.split(" ").map((name): [string, number] => [name, index + 1]),
  ),
);

export const FIRST_YEAR = 2000;
export const LAST_YEAR = 2100;

export type DayInText = { day: number; month: number; year: number | null };

/** What the text itself calls a day or an hour, by the position of its first digit. */
export type DateReading = {
  days: Map<number, DayInText>;
  times: Map<number, string>;
};

type Lexeme = { text: string; start: number };

const LEXEME = /\d{4}-\d{2}-\d{2}(?!\d)|\d+(?:[.:/]\d+)*|[\p{L}\p{M}]+|\S/gu;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NUMERIC_DATE = /^(\d{1,2})([./])(\d{1,2})(?:\2(\d{4}|\d{2}))?$/;
const SHORT_NUMBER = /^\d{1,2}$/;
const HOUR_AND_MINUTES = /^(\d{1,2})[.:](\d{2})$/;
const HOUR_WORD = /^godz(?:in\p{L}*)?$/u;
const DASH = /^[-‐‑‒–—−]$/;
// "31 marca" and "2000 zł" on the next line read as one phrase once white space is collapsed.
const CURRENCY = /^(?:zł|zl|złotych|pln|eur|euro|usd|€|\$)$/;

const isDash = (text: string | undefined) =>
  text !== undefined && DASH.test(text);
const isRangeSign = (text: string | undefined) => text === "do" || isDash(text);
const isDayJoiner = (text: string | undefined) =>
  isRangeSign(text) || text === "," || text === "i" || text === "oraz";

const yearInRange = (digits: string | undefined): number | null => {
  const year = digits?.length === 4 ? Number(digits) : NaN;
  return year >= FIRST_YEAR && year <= LAST_YEAR ? year : null;
};

function numericDate(text: string): DayInText | null {
  const iso = ISO_DATE.exec(text);
  const numeric = NUMERIC_DATE.exec(text);
  const day = Number(iso?.[3] ?? numeric?.[1]);
  const month = Number(iso?.[2] ?? numeric?.[3]);
  const possible = day >= 1 && day <= 31 && month >= 1 && month <= 12;
  return possible
    ? { day, month, year: yearInRange(iso?.[1] ?? numeric?.[4]) }
    : null;
}

function clockTime(text: string): string {
  const [hour = "", minutes = "00"] = text.split(/[.:]/);
  return `${hour.padStart(2, "0")}:${minutes}`;
}

class Reader {
  readonly reading: DateReading = { days: new Map(), times: new Map() };
  private readonly lexemes: Lexeme[];
  private readonly hours = new Set<number>();
  private readonly dated = new Set<number>();

  constructor(text: string) {
    this.lexemes = Array.from(text.matchAll(LEXEME), (match) => ({
      text: match[0],
      start: match.index,
    }));
  }

  read(): DateReading {
    this.lexemes.forEach((_, index) => this.markHours(index));
    this.lexemes.forEach((_, index) => {
      this.readNumericDate(index);
      this.readNamedMonth(index);
    });
    this.lexemes.forEach((_, index) => this.readTime(index));
    return this.reading;
  }

  private text(index: number): string | undefined {
    return this.lexemes[index]?.text;
  }

  private month(index: number): number | undefined {
    return MONTHS.get(this.text(index) ?? "");
  }

  // "15 000" is one amount, and the 19 of "covid19" is no number of its own.
  private isShortNumber(index: number): boolean {
    const previous = this.lexemes[index - 1];
    const isGlued =
      previous !== undefined &&
      previous.start + previous.text.length === this.lexemes[index]?.start &&
      /\p{L}$/u.test(previous.text) &&
      !HOUR_WORD.test(previous.text);
    return (
      SHORT_NUMBER.test(this.text(index) ?? "") &&
      !isGlued &&
      !/^\d{3}$/.test(this.text(index + 1) ?? "")
    );
  }

  private isHourLike(index: number): boolean {
    return (
      this.isShortNumber(index) || HOUR_AND_MINUTES.test(this.text(index) ?? "")
    );
  }

  private markHours(index: number): void {
    const word = this.text(index) ?? "";
    let first = index + 1;
    if (HOUR_WORD.test(word)) {
      if (this.text(first) === ".") first++;
      if (this.text(first) === "od") first++;
    } else if (word !== "o") return;

    if (NUMERIC_DATE.test(this.text(first) ?? "")) this.hours.add(first);
    if (!this.isHourLike(first)) return;
    this.hours.add(first);
    const last = first + 2;
    const isDay =
      this.isShortNumber(last) && this.month(last + 1) !== undefined;
    if (isRangeSign(this.text(first + 1)) && this.isHourLike(last) && !isDay)
      this.hours.add(last);
  }

  private addDay(index: number, date: DayInText): void {
    this.dated.add(index);
    this.reading.days.set(this.lexemes[index]!.start, date);
  }

  private readNumericDate(index: number): void {
    const date = numericDate(this.text(index) ?? "");
    if (date === null || this.hours.has(index)) return;
    this.addDay(index, date);
    const first = index - 2;
    if (
      !ISO_DATE.test(this.text(index)!) &&
      isDash(this.text(index - 1)) &&
      this.isShortNumber(first) &&
      !this.hours.has(first)
    )
      this.addDay(first, { ...date, day: Number(this.text(first)) });
  }

  private readNamedMonth(index: number): void {
    const month = this.month(index);
    if (month === undefined) return;
    const year = this.yearAfterMonth(index);
    let day = index - 1;
    while (this.isShortNumber(day) && !this.hours.has(day)) {
      this.addDay(day, { day: Number(this.text(day)), month, year });
      let before = day - 1;
      while (isDayJoiner(this.text(before))) before--;
      if (before === day - 1) return;
      day = before;
    }
  }

  private yearAfterMonth(index: number): number | null {
    const next = this.text(index + 1) === "." ? index + 2 : index + 1;
    if (CURRENCY.test(this.text(next + 1) ?? "")) return null;
    return yearInRange(this.text(next));
  }

  private readTime(index: number): void {
    const text = this.text(index) ?? "";
    if (this.dated.has(index)) return;
    const isTime =
      HOUR_AND_MINUTES.test(text) ||
      (this.isShortNumber(index) &&
        (this.hours.has(index) ||
          ["o", "od", "do"].includes(this.text(index - 1) ?? "") ||
          this.isRangeEnd(index, 1) ||
          this.isRangeEnd(index, -1)));
    if (isTime)
      this.reading.times.set(this.lexemes[index]!.start, clockTime(text));
  }

  private isRangeEnd(index: number, direction: 1 | -1): boolean {
    const other = index + 2 * direction;
    return (
      isRangeSign(this.text(index + direction)) &&
      this.isHourLike(other) &&
      !this.dated.has(other)
    );
  }
}

/** Expects lower-cased text with collapsed white space. */
export function readDates(text: string): DateReading {
  return new Reader(text).read();
}
