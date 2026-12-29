import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { EntryCard } from "./EntryCard";
import { entry } from "./testEntry";

describe("EntryCard", () => {
  it("shows the type, organiser, amount and a machine-readable date", () => {
    render(
      <MemoryRouter>
        <EntryCard
          entry={entry({
            type: "konkurs",
            organizer: "Example organiser",
            amountText: "Example amount",
            deadline: Date.UTC(2027, 2, 1, 11, 0),
          })}
          now={0}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Konkurs")).toBeInTheDocument();
    expect(screen.getByText("Example organiser")).toBeInTheDocument();
    expect(screen.getByText("Example amount")).toBeInTheDocument();
    const date = screen.getByText("Do 1 marca 2027, 12:00");
    expect(date.tagName).toBe("TIME");
    expect(date).toHaveAttribute("datetime", "2027-03-01T11:00:00.000Z");
  });
});
