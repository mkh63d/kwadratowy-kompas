import { describe, expect, it } from "vitest";
import { bigText } from "./bigText";

const NB = "\u00a0";

describe("bigText", () => {
  it.each([
    ["do 5000 zł", "do", `5000${NB}zł`],
    ["Do 18 stycznia", "Do", "18 stycznia"],
    ["OD 100 zł", "OD", `100${NB}zł`],
    ["od 2 do 5 osób", "od", "2 do 5 osób"],
  ])("keeps the prefix of %s as written", (text, prefix, value) => {
    expect(bigText(text)).toMatchObject({ prefix, value });
  });

  it.each(["do ustalenia", "dofinansowanie 5", "do5000", "Nagroda"])(
    "leaves %s whole",
    (text) => {
      expect(bigText(text).value).toBe(text);
      expect(bigText(text).prefix).toBeUndefined();
    },
  );

  it("does not take a prefix out of the middle", () => {
    expect(bigText("Nagroda do 5000 zł")).toMatchObject({
      value: `Nagroda do 5000${NB}zł`,
      size: "wrap",
    });
    expect(bigText("Nagroda do 5000 zł").prefix).toBeUndefined();
  });

  it("trims and folds runs of whitespace", () => {
    expect(bigText(`  do \n\t ustalenia${NB} ${NB}`).value).toBe(
      "do ustalenia",
    );
    expect(bigText("do \n 7").prefix).toBe("do");
  });

  it.each([
    ["5 000 000 zł", `5${NB}000${NB}000${NB}zł`],
    ["1 200 PLN", `1${NB}200${NB}PLN`],
    ["10 EUR i 5 € i 3 %", `10${NB}EUR i 5${NB}€ i 3${NB}%`],
    ["5 000,50 zł", `5${NB}000,50${NB}zł`],
    ["20 26 i 2026 1000", `20 26 i 2026 1000`],
    ["3 złote", "3 złote"],
    ["sala 5 zł", `sala 5${NB}zł`],
  ])("joins the numbers of %s", (text, value) => {
    expect(bigText(text).value).toBe(value);
  });

  it.each([
    [16, "line"],
    [17, "wrap"],
    [40, "wrap"],
    [41, "plain"],
  ])("sizes %i characters as %s", (length, size) => {
    expect(bigText("a".repeat(length)).size).toBe(size);
  });

  it("counts the value only, not the prefix", () => {
    expect(bigText(`do 1${"a".repeat(15)}`).size).toBe("line");
  });

  it.each([
    ["1ijlłIJ", 7 * 0.35],
    [".,:;'’|!-/()", 12 * 0.35],
    ["a 1", 0.64 + 0.35 + 0.35],
    ["ftr", 3 * 0.41],
    ["mwMW%@", 6],
    ["aąż0–", 5 * 0.64],
    ["AŁŻ+€&?", 7 * 0.77],
    ['"„”', 3 * 0.77],
    ["#=…—😀", 5 * 1.34],
  ])("adds up the width of %s", (text, em) => {
    expect(bigText(text).em).toBeCloseTo(em);
  });

  it("counts an emoji as one character", () => {
    expect(bigText("😀".repeat(16))).toMatchObject({ size: "line" });
    expect(bigText("😀".repeat(17))).toMatchObject({ size: "wrap" });
  });

  it("fits a wrapped text to its longest part", () => {
    expect(bigText(`aaaa ${"m".repeat(12)}`).em).toBe(12);
    expect(bigText("aaaa aaaa aaaa aaaa").em).toBe(7.5);
    // The number and "zł" are one part, because the space between is non-breaking.
    expect(bigText("nagroda 200000000000 zł").em).toBeCloseTo(
      12 * 0.64 + 0.35 + 0.64 + 0.35,
    );
  });

  it.each(["słowo ".repeat(17).slice(0, 100), "a".repeat(100)])(
    "sets 100 characters as plain text",
    (text) => {
      expect(bigText(text)).toEqual({
        value: text.trim(),
        size: "plain",
      });
    },
  );
});
