import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { EntryRow } from "./EntryRow";
import { entry } from "./testEntry";

const NOW = Date.UTC(2027, 0, 2);

function show(fields: Partial<PublicEntry>) {
  render(
    <MemoryRouter>
      <ul>
        <EntryRow entry={entry(fields)} now={NOW} />
      </ul>
    </MemoryRouter>,
  );
  return screen.getAllByRole("listitem")[0]!;
}

const picture = (row: HTMLElement) =>
  row.querySelector('[aria-hidden="true"]')?.textContent;

describe("EntryRow", () => {
  it("shows the title link, the summary and one line of facts", () => {
    const row = show({
      type: "dofinansowanie",
      organizer: "Example organiser",
      location: "Example place",
      amountText: "do 5000 zł",
      sponsored: true,
    });
    expect(
      within(row).getByRole("heading", { level: 3, name: "Example title" }),
    ).toBeInTheDocument();
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/w/example");
    expect(within(row).getByText("Example summary")).toBeInTheDocument();
    expect(
      within(row).getByText(
        "Dofinansowanie, Example organiser, Example place, do 5000 zł",
      ),
    ).toBeInTheDocument();
    expect(
      within(row).getByRole("list", { name: "Oznaczenia" }),
    ).toHaveTextContent("Sponsorowane");
  });

  it("says the date once, in full, and hides the drawn one", () => {
    const row = show({ deadline: Date.UTC(2027, 0, 18, 11) });
    expect(picture(row)).toBe("Do18 sty");
    const spoken = within(row).getByText("Do 18 stycznia 2027, 12:00");
    expect(spoken.tagName).toBe("TIME");
    expect(spoken).toHaveAttribute("datetime", "2027-01-18T11:00:00.000Z");
    expect(spoken.parentElement).toHaveClass("sr-only", "select-none");
    expect(row.querySelectorAll("time")).toHaveLength(1);
  });

  it("draws a range across months with a dash", () => {
    const row = show({
      type: "event",
      startsAt: Date.UTC(2027, 0, 28, 11),
      endsAt: Date.UTC(2027, 1, 3, 11),
    });
    expect(picture(row)).toBe("Od–do28 sty– 3 lut");
  });

  it("shows the publication date of news", () => {
    const row = show({ type: "news", publishedAt: Date.UTC(2026, 11, 28, 11) });
    expect(picture(row)).toBe("Z dnia28 gru");
    expect(within(row).getByText("News")).toBeInTheDocument();
    const time = within(row).getByText("28 grudnia 2026");
    expect(time.tagName).toBe("TIME");
    expect(time.parentElement).toHaveTextContent(
      "Opublikowano 28 grudnia 2026",
    );
  });

  it("writes that there is no term as plain text", () => {
    const row = show({});
    expect(within(row).getByText("Bez terminu")).not.toHaveClass("sr-only");
    expect(row.querySelector("time, [aria-hidden]")).toBeNull();
  });
});
