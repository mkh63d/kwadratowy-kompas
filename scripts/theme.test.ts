import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const css = read("src/index.css");
const theme = /@theme[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const colors = new Map(
  [...theme.matchAll(/--color-([\w-]+):\s*([^;]+);/g)].map((match) => [
    match[1]!,
    match[2]!.trim(),
  ]),
);

function hex(name: string): string {
  const value = colors.get(name);
  if (!value) throw new Error(`no --color-${name} in src/index.css`);
  const alias = /^var\(--color-([\w-]+)\)$/.exec(value)?.[1];
  if (alias) return hex(alias);
  if (!/^#[\da-f]{6}$/i.test(value))
    throw new Error(`--color-${name} is not a six digit hex: ${value}`);
  return value;
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(color.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(hex(a)), luminance(hex(b))].sort(
    (x, y) => x - y,
  );
  return (high! + 0.05) / (low! + 0.05);
}

const accents = ["lime", "blue", "coral", "yellow", "mint"];
const dark = ["canvas", "card", "card-hover"];
const on = (foregrounds: string[], backgrounds: string[]) =>
  foregrounds.flatMap((fg) =>
    backgrounds.map((bg): [string, string] => [fg, bg]),
  );

const textPairs = [
  ...on(["fg", "muted"], [...dark, "raised"]),
  ...on(["ink", "ink-muted"], ["paper"]),
  ...on(["ink"], [...accents, "accent"]),
  ...on(accents, dark),
];
// Control borders and the focus outline.
const borderPairs = [
  ...on(["control"], dark),
  ...on(["fg"], [...dark, "raised"]),
  ...on(["ink"], ["paper", ...accents]),
];
const decorative = ["line"];

describe("colour tokens", () => {
  it.each(textPairs)("text %s on %s has at least 4.5:1", (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(borderPairs)("border %s on %s has at least 3:1", (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it("checks every colour, except the decorative ones", () => {
    const checked = new Set([...textPairs, ...borderPairs].flat());
    expect([...colors.keys()].filter((name) => !checked.has(name))).toEqual(
      decorative,
    );
  });
});

const fontHashes = {
  "bricolage-grotesque-latin-ext.woff2": [
    18716,
    "a64346ad14f795677589223b8f6466545391cd257cb2f054fc87c08eafe01b3b",
  ],
  "bricolage-grotesque-latin.woff2": [
    41248,
    "183c5d98c55eca732194a0ed8ffa9c41621d573e6ffc95a0117953c9f981ced4",
  ],
};

describe("font files", () => {
  const files = readdirSync(path.join(root, "src/fonts")).sort();
  const bytes = (file: string) =>
    readFileSync(path.join(root, "src/fonts", file));

  it("are the unchanged Google Fonts files", () => {
    expect(
      Object.fromEntries(
        files.map((file) => [
          file,
          [
            bytes(file).length,
            createHash("sha256").update(bytes(file)).digest("hex"),
          ],
        ]),
      ),
    ).toEqual(fontHashes);
  });

  it("fit in 64 KB together", () => {
    const total = files.reduce((sum, file) => sum + bytes(file).length, 0);
    expect(total).toBeLessThanOrEqual(64 * 1024);
  });

  it("ship with their licence", () => {
    expect(read("public/fonts/OFL.txt")).toContain("SIL OPEN FONT LICENSE");
  });
});

describe("built font addresses", () => {
  it("are the same in the preload and the CSS, on our own origin", async () => {
    const result = await build({
      root,
      configFile: path.join(root, "vite.config.ts"),
      logLevel: "silent",
      build: { write: false },
    });
    const output = [result].flat().flatMap((item) => {
      if (!("output" in item)) throw new Error("vite did not build once");
      return item.output;
    });
    const sources = (extension: string) =>
      output
        .flatMap((file) =>
          file.type === "asset" && file.fileName.endsWith(extension)
            ? [String(file.source)]
            : [],
        )
        .join("\n");

    const preloads = (sources(".html").match(/<link[^>]*>/g) ?? [])
      .filter((tag) => tag.includes('rel="preload"'))
      .map((tag) => /href="([^"]*)"/.exec(tag)?.[1]);
    const inCss = [
      ...sources(".css").matchAll(/url\(["']?([^"')]*\.woff2[^"')]*)/g),
    ].map((match) => match[1]);

    expect(preloads.sort()).toEqual(inCss.sort());
    expect(inCss).toHaveLength(2);
    for (const address of inCss)
      expect(address).toMatch(/^\/assets\/[\w-]+\.woff2$/);
  }, 120_000);
});
