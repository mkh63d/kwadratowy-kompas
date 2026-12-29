import { expect, test } from "@playwright/test";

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
