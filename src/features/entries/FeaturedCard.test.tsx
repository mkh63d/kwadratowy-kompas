import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { FeaturedCard } from "./FeaturedCard";
import { TYPE_LABELS } from "./labels";
import { entry } from "./testEntry";

const NOW = Date.UTC(2027, 0, 1, 12);
const DEADLINE = Date.UTC(2027, 0, 18, 11);

function show(fields: Partial<PublicEntry>, wide = true) {
  return render(
    <MemoryRouter>
      <ul>
        <FeaturedCard entry={entry(fields)} now={NOW} wide={wide} />
      </ul>
    </MemoryRouter>,
  );
}

const card = () => screen.getByRole("link").closest("li")!;
const bigBox = () => card().querySelector(".\\@container")!;

describe("FeaturedCard", () => {
  it.each([
    ["dofinansowanie", "text-lime"],
    ["konkurs", "text-yellow"],
    ["hackathon", "text-coral"],
    ["szkolenie", "text-blue"],
    ["event", "text-mint"],
    ["ogloszenie", "text-fg"],
  ] as const)("writes the type %s as a word in its colour", (type, colour) => {
    show({ type });
    expect(screen.getByText(TYPE_LABELS[type])).toHaveClass(colour);
    expect(bigBox()).toHaveClass(colour);
  });

  it("has one link, named by the title, that covers the card", () => {
    show({ slug: "abc", title: "Mikrogranty", organizer: "Org" });
    const link = screen.getByRole("link", { name: "Mikrogranty" });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(link).toHaveAttribute("href", "/w/abc");
    expect(link).toHaveClass("after:absolute", "after:inset-0");
    expect(card()).toHaveClass("relative");
    expect(screen.getByRole("heading", { level: 3 })).toContainElement(link);
  });

  it("makes the amount big and puts the date below, each once", () => {
    show({ amountText: "do 5000 zł", deadline: DEADLINE, organizer: "Org" });
    expect(bigBox()).toHaveTextContent("do 5000 zł");
    expect(card().textContent.match(/5000/g)).toHaveLength(1);
    expect(card().textContent.match(/stycznia/g)).toHaveLength(1);
    expect(screen.getByText(/stycznia/).tagName).toBe("TIME");
    expect(bigBox()).not.toHaveTextContent("stycznia");
    expect(screen.getByText("Org")).toBeInTheDocument();
  });

  it("makes the date of an event big and puts the amount below", () => {
    show({ type: "event", startsAt: DEADLINE, amountText: "100 zł" });
    expect(bigBox()).toHaveTextContent("18 sty");
    expect(screen.getByText("100 zł")).toBeInTheDocument();
    expect(card().querySelectorAll("time")).toHaveLength(1);
  });

  it("says there is no date, once", () => {
    show({});
    expect(screen.getAllByText("Bez terminu")).toHaveLength(1);
    expect(card().querySelector("time")).toBeNull();
  });

  it("lists the labels, with a mark that is not read out", () => {
    show({ featured: true, sponsored: true });
    const labels = within(screen.getByRole("list", { name: "Oznaczenia" }));
    expect(labels.getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      ["Wyróżnione", "Sponsorowane"],
    );
    expect(
      labels.getAllByRole("listitem")[0]?.firstElementChild,
    ).toHaveAttribute("aria-hidden", "true");
  });

  it("has no empty label list", () => {
    show({});
    expect(screen.queryByRole("list", { name: "Oznaczenia" })).toBeNull();
  });

  it("shows the summary and sizes a wide and a small card differently", () => {
    const { unmount } = show({ summary: "Opis" }, true);
    expect(screen.getByText("Opis")).toBeInTheDocument();
    expect(card()).toHaveClass("col-span-full", "md:col-auto", "p-card");
    expect(bigBox()).toHaveClass("[--big-max:5rem]", "desk:[--big-max:4rem]");
    unmount();

    show({ summary: "Opis" }, false);
    expect(screen.getByText("Opis")).toBeInTheDocument();
    expect(card()).not.toHaveClass("col-span-full");
    expect(card()).toHaveClass("px-3.5", "py-4", "md:p-card");
    expect(bigBox()).toHaveClass(
      "[--big-max:1.625rem]",
      "md:[--big-max:2.5rem]",
    );
    expect(screen.getByText("Konkurs").parentElement).toHaveClass(
      "flex-col",
      "text-sm",
    );
  });
});
