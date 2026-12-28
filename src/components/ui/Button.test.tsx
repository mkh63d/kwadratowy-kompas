import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";

const PRIMARY =
  "rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50";

const classesOf = (element: Element) =>
  element.className.split(" ").filter(Boolean).sort();

describe("Button", () => {
  it.each([undefined, "primary"] as const)(
    "keeps the classes it had before variants (variant: %s)",
    (variant) => {
      render(
        <Button variant={variant} className="w-full">
          Zapisz
        </Button>,
      );
      expect(classesOf(screen.getByRole("button"))).toEqual(
        `${PRIMARY} w-full`.split(" ").sort(),
      );
    },
  );

  it.each([
    ["secondary", "bg-white"],
    ["danger", "bg-red-700"],
  ] as const)("styles the %s variant", (variant, background) => {
    render(<Button variant={variant}>Zapisz</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass(
      background,
      "focus-visible:outline-2",
      "disabled:opacity-50",
    );
    expect(button).not.toHaveClass("bg-indigo-600");
    expect(button).not.toHaveAttribute("variant");
  });

  it("can be focused through a ref", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Pokaż więcej</Button>);
    ref.current?.focus();
    expect(screen.getByRole("button")).toHaveFocus();
  });

  it("does not submit a form unless told to", async () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) =>
      event.preventDefault(),
    );
    render(
      <form onSubmit={onSubmit}>
        <Button>Zwykły</Button>
        <Button type="submit" variant="secondary">
          Wyślij
        </Button>
      </form>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Zwykły" }));
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Wyślij" }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
