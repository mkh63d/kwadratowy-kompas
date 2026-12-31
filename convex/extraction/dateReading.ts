// Works on lexemes and never on one big pattern: the text is untrusted and up to 20 000
// characters long, and a backtracking pattern for "1, 2, 3 … stycznia" would take quadratic time.

const MONTH_NAMES = [
  "styczeń stycznia styczniowi styczniem styczniu sty stycz",
  "luty lutego lutemu lutym lut",
  "marzec marca marcowi marcem marcu mar marz",
  "kwiecień kwietnia kwietniowi kwietniem kwietniu kwi kwiet",
  "maj maja majowi majem maju",
  "czerwiec czerwca czerwcowi czerwcem czerwcu cze czer czerw",
  "lipiec lipca lipcowi lipcem lipcu lip",
  "sierpień sierpnia sierpniowi sierpniem sierpniu sie sier sierp",
  "wrzesień września wrześniowi wrześniem wrześniu wrz wrześ wrzes wrzesnia",
  "październik października październikowi październikiem październiku paź paźdz pazdziernika",
  "listopad listopada listopadowi listopadem listopadzie lis list",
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
const TWO_DAYS = /^(\d{1,2})\/(\d{1,2})$/;
const HOUR_WORD = /^g(?:odz(?:in\p{L}*)?)?$/u;
const BEFORE_HOUR = new Set([".", ":", "od", "ok", "około"]);
const ABOUT_OR_AFTER = new Set(["ok", "około", "po"]);
const DASH = /^[-‐‑‒–—−]$/;
// After one of these a number is a count or a price, not an hour or a year.
const UNITS = new Set(
  (
    "zł zl złotych pln eur euro usd gr € $ % procent proc + tys tyś tysięcy mln mld " +
    "osób os uczestników uczestniczek miejsc ludzi firm zespołów drużyn startupów " +
    "lat minut godzin"
  ).split(" "),
);

// Only 2, 3 and 4 go with these forms. After "o 17" they start a new line: "Miejsca ograniczone".
const UNITS_AFTER_2_TO_4 = new Set(["osoby", "miejsca"]);
const ENDS_WITH_2_TO_4 = /(?:^|[^1])[2-4]$/;

const isDash = (text: string | undefined) =>
  text !== undefined && DASH.test(text);
const isRangeSign = (text: string | undefined) => text === "do" || isDash(text);
const isDayJoiner = (text: string | undefined) =>
  isRangeSign(text) || [",", "i", "oraz", "lub", "albo"].includes(text ?? "");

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
  private readonly namedHours = new Set<number>();
  private readonly dated = new Set<number>();

  constructor(text: string) {
    this.lexemes = Array.from(text.matchAll(LEXEME), (match) => ({
      text: match[0],
      start: match.index,
    }));
  }

  read(): DateReading {
    this.lexemes.forEach((_, index) => {
      this.markHours(index);
      this.markOtherEnd(index);
    });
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

  private isGlued(index: number): boolean {
    const previous = this.lexemes[index - 1];
    return (
      previous !== undefined &&
      previous.start + previous.text.length === this.lexemes[index]?.start
    );
  }

  // "15 000" is one amount, and the 19 of "covid19" is no number of its own.
  private isShortNumber(index: number): boolean {
    const previous = this.text(index - 1) ?? "";
    const endsWord =
      this.isGlued(index) &&
      /\p{L}$/u.test(previous) &&
      !HOUR_WORD.test(previous);
    return (
      SHORT_NUMBER.test(this.text(index) ?? "") &&
      !endsWord &&
      !/^\d{3}$/.test(this.text(index + 1) ?? "")
    );
  }

  private isHourLike(index: number): boolean {
    return (
      this.isShortNumber(index) || HOUR_AND_MINUTES.test(this.text(index) ?? "")
    );
  }

  private isUnit(index: number): boolean {
    const text = this.text(index) ?? "";
    if (UNITS.has(text)) return true;
    if (UNITS_AFTER_2_TO_4.has(text))
      return ENDS_WITH_2_TO_4.test(this.text(index - 1) ?? "");
    if ((text === "k" || text === "m") && this.isGlued(index)) return true;
    const word = text === "." ? index + 1 : index;
    return this.text(word) === "roku" && this.text(word + 1) === "życia";
  }

  // In "10–15 osób" and "20,50 zł" the unit belongs to both numbers.
  private hasUnit(index: number): boolean {
    if (this.isUnit(index + 1)) return true;
    const sign = this.text(index + 1);
    const isGlued = this.isGlued(index + 1) && this.isGlued(index + 2);
    const isPair =
      (sign === "," && isGlued) ||
      (isRangeSign(sign) &&
        !this.isRangeEnd(index, -1) &&
        // "o 17 – 20 miejsc" is an hour and a count.
        (isGlued || !this.hours.has(index)));
    return isPair && this.isHourLike(index + 2) && this.isUnit(index + 3);
  }

  private isDayBeforeMonth(index: number): boolean {
    return this.isShortNumber(index) && this.month(index + 1) !== undefined;
  }

  // The 16 of "16–18 stycznia", "16 i 18 stycznia" and "16–18.01".
  private startsDays(index: number): boolean {
    const joiner = this.text(index + 1);
    const last = index + 2;
    if (!this.isShortNumber(index) || joiner === "," || !isDayJoiner(joiner))
      return false;
    const date = numericDate(this.text(last) ?? "");
    const lastDay = this.isDayBeforeMonth(last)
      ? Number(this.text(last))
      : isDash(joiner)
        ? date?.day
        : undefined;
    return lastDay !== undefined && Number(this.text(index)) < lastDay;
  }

  private isSpacedDash(index: number): boolean {
    return isDash(this.text(index)) && !this.isGlued(index);
  }

  private markHours(index: number): void {
    const word = this.text(index) ?? "";
    const isNamed = HOUR_WORD.test(word);
    const isLoose = ABOUT_OR_AFTER.has(word);
    if (!isNamed && !isLoose && word !== "o") return;

    let first = index + 1;
    let canBeDay = isLoose || word === "g";
    if (isLoose && this.text(first) === ".") first++;
    while (isNamed && BEFORE_HOUR.has(this.text(first) ?? "")) {
      if (this.text(first) === ":") {
        // "Data i godzina: 16.01, 17:00"
        if (["data", "termin"].includes(this.text(index - 2) ?? "")) return;
        canBeDay = true;
      }
      first++;
    }

    if (canBeDay) {
      const isDate = isLoose && numericDate(this.text(first) ?? "") !== null;
      const isDay = this.isDayBeforeMonth(first) || this.startsDays(first);
      if (isDay || isDate || !this.isHourLike(first)) return;
      // "ok. 10 – 15 osób" is a count, while "po 17 – 20 miejsc" is an hour and a count.
      if (isLoose && word !== "po" && this.hasUnit(first)) return;
    } else if (NUMERIC_DATE.test(this.text(first) ?? "")) this.hours.add(first);
    this.markHourList(first, isNamed);
  }

  private markHourList(first: number, isNamed: boolean): void {
    let isAfterRange = false;
    for (let index = first; this.isHourLike(index); index += 2) {
      if (index !== first) {
        const sign = this.text(index - 1);
        const isSpacedDash = this.isSpacedDash(index - 1);
        const isDate = numericDate(this.text(index)!) !== null;
        const isFirstRange = index === first + 2 && isRangeSign(sign);
        const isOther =
          (isDate && (!isFirstRange || this.text(first)!.includes(":"))) ||
          (isAfterRange && isRangeSign(sign)) ||
          (sign === "," && (this.hasUnit(index) || !this.isLater(index))) ||
          (isSpacedDash && this.isUnit(index + 1));
        const canStartDays = sign === "," || isSpacedDash;
        if (
          isOther ||
          this.isDayBeforeMonth(index) ||
          (canStartDays && this.startsDays(index))
        )
          return;
        isAfterRange = isRangeSign(sign);
      }
      this.hours.add(index);
      if (isNamed) this.namedHours.add(index);
      if (!isDayJoiner(this.text(index + 1))) return;
    }
  }

  // "o 17, 15, 16 i 17 stycznia" is one hour and three days.
  private isLater(index: number): boolean {
    const hour = (at: number) => parseInt(this.text(at) ?? "", 10);
    return hour(index) > hour(index - 2);
  }

  // In "9:30–17" the start is visibly a time, so the end is one too. In "9–17:30" the 9 needs no
  // mark: a time follows it, so it cannot be read as a day.
  private markOtherEnd(index: number): void {
    const text = this.text(index) ?? "";
    if (!HOUR_AND_MINUTES.test(text) || numericDate(text) !== null) return;
    const other = index + 2;
    if (
      isRangeSign(this.text(index + 1)) &&
      this.isShortNumber(other) &&
      !this.isDayBeforeMonth(other) &&
      !(this.isSpacedDash(index + 1) && this.startsDays(other))
    )
      this.hours.add(other);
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
      this.startsDays(first) &&
      !this.hours.has(first)
    )
      this.addDay(first, { ...date, day: Number(this.text(first)) });
  }

  private readNamedMonth(index: number): void {
    const month = this.month(index);
    if (month === undefined) return;
    const year = this.yearAfterMonth(index);
    let day = index - 1;
    const pair = TWO_DAYS.exec(this.text(day) ?? "");
    if (pair && !this.hours.has(day)) {
      const [, first = "", second = ""] = pair;
      this.addDay(day, { day: Number(first), month, year });
      this.reading.days.set(this.lexemes[day]!.start + first.length + 1, {
        day: Number(second),
        month,
        year,
      });
    }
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
    if (this.isUnit(next + 1)) return null;
    return yearInRange(this.text(next));
  }

  private readTime(index: number): void {
    const text = this.text(index) ?? "";
    if (this.dated.has(index)) return;
    const isTime =
      HOUR_AND_MINUTES.test(text) ||
      (this.isShortNumber(index) &&
        (this.hours.has(index) ||
          ["od", "do"].includes(this.text(index - 1) ?? "") ||
          this.isRangeEnd(index, 1) ||
          this.isRangeEnd(index, -1)));
    const isCount =
      !text.includes(":") && !this.namedHours.has(index) && this.hasUnit(index);
    if (isTime && !isCount)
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
