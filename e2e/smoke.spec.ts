// The callbacks of `evaluate` run in the browser.
/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";

test("home page renders in offline mode", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Kwadratowy Kompas" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Tryb offline");
  await expect(
    page.getByRole("link", { name: "Kod źródłowy" }),
  ).toHaveAttribute("href", /github\.com\/mkh63d\/kwadratowy-kompas/);
});

test("unknown route shows not-found and links back home", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(
    page.getByRole("heading", { name: "Nie znaleziono strony" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Kod źródłowy" })).toBeVisible();
  await page.getByRole("link", { name: "Wróć na stronę główną" }).click();
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Kwadratowy Kompas" }),
  ).toBeVisible();
});

test("account page says it needs the server in offline mode", async ({
  page,
}) => {
  await page.goto("/konto");
  await expect(
    page.getByRole("heading", { level: 1, name: "Konto" }),
  ).toBeVisible();
  await expect(
    page.getByText("Ta strona potrzebuje połączenia z serwerem."),
  ).toBeVisible();
});

test("home page says it needs the server in offline mode", async ({ page }) => {
  await page.goto("/?typ=konkurs&q=abc");
  await expect(
    page.getByRole("heading", { level: 1, name: "Kwadratowy Kompas" }),
  ).toBeVisible();
  await expect(
    page.getByText("Ta strona potrzebuje połączenia z serwerem."),
  ).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Wyróżnione" })).toHaveCount(0);
});

test("the menu opens the news page, offline", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Newsy" }).click();
  await expect(page).toHaveURL("/newsy");
  await expect(
    page.getByRole("heading", { level: 1, name: "Newsy" }),
  ).toBeFocused();
  await expect(
    page.getByText("Ta strona potrzebuje połączenia z serwerem."),
  ).toBeVisible();
});

test("entry page says it needs the server in offline mode", async ({
  page,
}) => {
  await page.goto("/w/x");
  await expect(
    page.getByRole("heading", { level: 1, name: "Wpis" }),
  ).toBeVisible();
  await expect(
    page.getByText("Ta strona potrzebuje połączenia z serwerem."),
  ).toBeVisible();
});

for (const [path, heading] of [
  ["/panel", "Kolejka"],
  ["/panel/wpisy", "Wpisy"],
] as const) {
  test(`${path} says it needs the server in offline mode`, async ({ page }) => {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: heading }),
    ).toBeVisible();
    await expect(
      page.getByText("Ta strona potrzebuje połączenia z serwerem."),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Panel" })).toHaveCount(0);
  });
}

const SCREENS = [
  ["/", "Kwadratowy Kompas"],
  ["/newsy", "Newsy"],
  ["/konto", "Konto"],
  ["/panel", "Kolejka"],
  ["/w/x", "Wpis"],
] as const;

async function open(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(
    page.getByRole("heading", { level: 1, name: heading }),
  ).toBeVisible();
  // The fallback font has other widths.
  await page.evaluate(() => document.fonts.ready);
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });

test("no screen scrolls sideways at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [path, heading] of SCREENS) {
    await open(page, path, heading);
    expect(await sidewaysScroll(page), path).toBe(0);
  }
});

test("no screen scrolls sideways at 360 px with 32 px text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  // The browser's own setting: a root `font-size` would not move media queries.
  const browser = await page.context().newCDPSession(page);
  await browser.send("Page.enable");
  await browser.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  for (const [path, heading] of SCREENS) {
    await open(page, path, heading);
    expect(
      await page.evaluate(() => matchMedia("(width < 22em)").matches),
    ).toBe(true);
    expect(await sidewaysScroll(page), path).toBe(0);
  }
});

const INK = "rgb(16, 16, 20)";

test("the entry page draws its cards and leads back to the list", async ({
  page,
}) => {
  await open(page, "/w/x", "Wpis");
  await expect(page.locator("main header")).toHaveCSS(
    "background-color",
    "rgb(31, 32, 39)",
  );
  const back = page.getByRole("link", { name: "Okazje" });
  expect((await back.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Kwadratowy Kompas" }),
  ).toBeFocused();
});

test("the page is dark, and paper keeps ink text and focus", async ({
  page,
}) => {
  await open(page, "/", "Kwadratowy Kompas");
  const root = page.locator("html");
  await expect(root).toHaveCSS("color-scheme", "dark");
  await expect(root).toHaveCSS("background-color", INK);
  await expect(root).toHaveCSS("color", "rgb(255, 255, 255)");
  // A background on `body` would cover the dark one.
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );

  await page.locator("main").evaluate((main) => {
    main.insertAdjacentHTML(
      "beforeend",
      '<p class="on-paper"><a class="link" href="/">na papierze</a></p>',
    );
  });
  const link = page.getByRole("link", { name: "na papierze" });
  await link.focus();
  await expect(link).toHaveCSS("color", INK);
  await expect(link).toHaveCSS("outline-style", "solid");
  await expect(link).toHaveCSS("outline-width", "3px");
  await expect(link).toHaveCSS("outline-color", INK);
});

for (const [path, role, accent] of [
  ["/panel", "moderator", "rgb(143, 174, 255)"],
  ["/panel/przelaczniki", "admin", "rgb(255, 216, 77)"],
] as const) {
  test(`${role} pages have their own accent`, async ({ page }) => {
    await page.goto(path);
    const section = page.locator("[data-accent]");
    await section.evaluate((element) => {
      element.insertAdjacentHTML(
        "beforeend",
        '<span class="bg-accent">akcent</span>',
      );
    });
    await expect(section.getByText("akcent")).toHaveCSS(
      "background-color",
      accent,
    );
  });
}

test("each font file is fetched once, from our own origin", async ({
  page,
  baseURL,
}) => {
  const fetched: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.resourceType() === "font" || url.pathname.endsWith(".woff2")) {
      fetched.push(url);
    }
  });
  await open(page, "/", "Kwadratowy Kompas");
  // Polish text needs both files.
  expect(
    await page.evaluate(() =>
      [...document.fonts].map((face) => face.status).sort(),
    ),
  ).toEqual(["loaded", "loaded"]);

  expect(fetched.map((url) => url.origin)).toEqual([baseURL, baseURL]);
  expect(new Set(fetched.map((url) => url.pathname)).size).toBe(2);
});

test("the font licence is served", async ({ request }) => {
  const response = await request.get("/fonts/OFL.txt");
  // A missing file still answers 200, with the app's HTML.
  expect(await response.text()).toMatch(
    /^Copyright[\s\S]*SIL OPEN FONT LICENSE/,
  );
});
