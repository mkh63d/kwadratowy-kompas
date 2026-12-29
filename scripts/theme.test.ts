import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const css = read("src/index.css");
const themeBlock = /@theme[^{]*\{([^}]*)\}/.exec(css);
const theme = themeBlock?.[1] ?? "";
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
  ...on(["control"], [...dark, "paper"]),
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

describe("theme", () => {
  it("drops the default palette before it names a colour", () => {
    expect(theme.trim().startsWith("--color-*: initial;")).toBe(true);
  });

  it("overrides no colour token outside the block, except the accent", () => {
    const rest = css.replace(themeBlock![0], "");
    expect(rest.match(/--color-[\w*-]+:[^;]+/g)).toEqual([
      "--color-accent: var(--color-blue)",
      "--color-accent: var(--color-yellow)",
    ]);
  });

  it("is dark on the root, with a light focus outline", () => {
    const html = /\n {2}html \{([^}]*)\}/.exec(css)?.[1];
    expect(html).toContain("color-scheme: dark;");
    expect(html).toContain("background-color: var(--color-canvas);");
    expect(html).toContain("color: var(--color-fg);");
    expect(css).not.toContain("color-scheme: light");
    expect(css).toMatch(
      /\n {2}:focus-visible \{\s*outline: 3px solid var\(--color-fg\);/,
    );
  });

  it("keeps a standalone link inside its column", () => {
    expect(css).toMatch(/@utility link-block \{[^}]*max-width: 100%;/);
  });
});

const PALETTE =
  "slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const UTILITY =
  "bg|text|border(?:-[trblxyse])?|outline|ring|ring-offset|inset-ring|shadow|inset-shadow|drop-shadow|text-shadow|accent|caret|fill|stroke|divide|decoration|placeholder|from|via|to";
const OLD_COLOUR = new RegExp(
  [
    // Variants, such as `hover:` or `aria-[current=page]:`, are part of the name.
    "(?:[^\\s\"'`]*:)?!?(?<![\\w-])",
    "(?:",
    `(?:${UTILITY})-`,
    "(?:",
    `(?:(?:${PALETTE})-\\d{2,3}|white|black)(?![\\w-])`,
    // A colour name is all lower case; system colours such as `GrayText` are not.
    `|\\[(?:color:|[a-z]+\\]|[^\\]\\s"']*?(?:#[\\da-fA-F]{3}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(|gradient\\())[^\\]\\s]*\\]?`,
    ")",
    "|\\[(?:[\\w-]*color|background(?:-image)?|fill|stroke):[^\\]\\s]*\\]",
    ")",
    "(?:/[\\w.%\\[\\]-]+)?!?",
  ].join(""),
  "g",
);
// A colour written outside a class: `style={{ color: "#333" }}`, `<svg fill="red">`.
const RAW_COLOUR =
  /(?<![\w-])(?:fill|stroke|stopColor|color|background|backgroundColor|borderColor|outlineColor)\s*(?:=\s*\{?|:\s*)["'`](?!(?:currentColor|none|transparent|inherit)["'`]|var\(--color-)[^"'`]*["'`]/g;
const oldColours = (text: string) => [
  ...(text.match(OLD_COLOUR) ?? []),
  ...(text.match(RAW_COLOUR) ?? []),
];

describe("old palette", () => {
  it.each([
    "text-slate-600",
    "bg-white",
    "text-black",
    "hover:bg-red-50",
    "aria-[current=page]:text-slate-900",
    "focus-visible:outline-indigo-600",
    "border-t-amber-300",
    "divide-slate-200",
    "accent-indigo-600",
    "bg-black/50",
    "!text-red-700",
    "text-[#333]",
    "bg-[rgb(0,0,0)]",
    "shadow-[0_0_0_1px_#000]",
    "border-[red]",
    "[color:red]",
    "bg-[navy]",
    "text-[crimson]",
    "bg-[linear-gradient(red,blue)]",
    "[fill:red]",
    "[border-top-color:red]",
  ])("finds %s", (name) => {
    expect(oldColours(`const A = \`p-2 ${name} \${b}\`;`)).toEqual([name]);
  });

  it.each([
    "text-muted",
    "bg-canvas",
    "text-lime",
    "border-transparent",
    "outline-[Highlight]",
    "border-[GrayText]",
    "text-[min(0.875rem,4vw)]",
    "border-l-9",
    "transition-colors",
    "whitespace-pre-wrap",
    "[forced-color-adjust:none]",
  ])("allows %s", (name) => {
    expect(oldColours(`className="${name}"`)).toEqual([]);
  });

  it.each([
    ['style={{ color: "#333" }}', 'color: "#333"'],
    ['<svg fill="#333">', 'fill="#333"'],
    ["<path stroke={'red'} />", "stroke={'red'"],
    ['{ backgroundColor: "rgb(0 0 0)" }', 'backgroundColor: "rgb(0 0 0)"'],
  ])("finds the colour in %s", (code, found) => {
    expect(oldColours(code)).toEqual([found]);
  });

  it.each([
    '<svg fill="currentColor">',
    '<svg fill="none">',
    'style={{ color: "var(--color-lime)" }}',
    "const color = TYPE_COLOURS[type];",
  ])("allows %s", (code) => {
    expect(oldColours(code)).toEqual([]);
  });

  it("is used nowhere under src/", () => {
    const found = readdirSync(path.join(root, "src"), {
      recursive: true,
      encoding: "utf8",
    })
      .filter((file) => /\.(tsx?|css)$/.test(file) && !/\.test\./.test(file))
      .flatMap((file) =>
        oldColours(read(path.join("src", file))).map(
          (name) => `src/${file.replaceAll("\\", "/")}: ${name}`,
        ),
      );
    expect(found).toEqual([]);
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

describe("font preloads", () => {
  it("are anonymous font requests, so that the CSS reuses them", () => {
    const preloads = (read("index.html").match(/<link[^>]*>/g) ?? []).filter(
      (tag) => tag.includes('rel="preload"'),
    );
    expect(preloads).toHaveLength(2);
    for (const tag of preloads) {
      expect(tag).toContain('as="font"');
      expect(tag).toContain('type="font/woff2"');
      expect(tag).toMatch(/\scrossorigin[\s=]/);
    }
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
