export type BigTextParts = { prefix?: string; value: string } & (
  { size: "line" | "wrap"; em: number } | { size: "plain"; em?: undefined }
);

const LINE_MAX = 16;
const WRAP_MAX = 40;
const WRAP_MIN_EM = 7.5;

// Upper bounds of the advance widths of the app font at weight 800 and -0.04em
// tracking; the first match wins.
const WIDTHS: [RegExp, number][] = [
  [/[\s1ijlłIJ.,:;'’|!\-/()]/u, 0.35],
  [/[ftr]/u, 0.41],
  [/[mwMW%@]/u, 1],
  [/[\p{Ll}\p{Nd}–]/u, 0.64],
  [/[\p{Lu}+€&?"„”]/u, 0.77],
];
const WIDEST_EM = 1.34;

function widthOf(text: string): number {
  return [...text].reduce(
    (sum, char) =>
      sum + (WIDTHS.find(([chars]) => chars.test(char))?.[1] ?? WIDEST_EM),
    0,
  );
}

const DIGIT_GROUP = /(\d) (?=\d{3}(?!\d))/g;
const BEFORE_UNIT = /(\d) (?=(?:zł|PLN|EUR)(?!\p{L})|[€%])/gu;

export function bigText(text: string): BigTextParts {
  const clean = text.trim().replace(/\s+/g, " ");
  const prefixed = /^(do|od) (\d.*)$/iu.exec(clean);
  const value = (prefixed?.[2] ?? clean)
    .replace(DIGIT_GROUP, "$1\u00a0")
    .replace(BEFORE_UNIT, "$1\u00a0");
  const base = { ...(prefixed && { prefix: prefixed[1] }), value };

  const length = [...value].length;
  if (length > WRAP_MAX) return { ...base, size: "plain" };
  if (length <= LINE_MAX) {
    return { ...base, size: "line", em: widthOf(value) };
  }
  // A non-breaking space keeps its neighbours in one part.
  const longest = Math.max(...value.split(" ").map(widthOf));
  return { ...base, size: "wrap", em: Math.max(WRAP_MIN_EM, longest) };
}
