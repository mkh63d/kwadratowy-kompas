import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { buttonClass } from "./buttonClass";

const DISABLED_LOOK = [
  "cursor-not-allowed",
  "border-dashed",
  "border-control",
  "bg-transparent",
  "text-muted",
];

describe("Button", () => {
  it.each([
    [undefined, ["bg-accent", "text-ink"]],
    ["primary", ["bg-accent", "text-ink"]],
    ["secondary", ["bg-raised", "text-fg"]],
    ["danger", ["border-fg", "text-fg"]],
  ] as const)("styles the %s variant", (variant, classes) => {
    render(
      <Button variant={variant} className="w-full">
        Zapisz
      </Button>,
    );
    const button = screen.getByRole("button");
    expect(button).toHaveClass(
      ...classes,
      "rounded-3xl",
      "min-h-12",
      "font-bold",
      "w-full",
    );
    expect(button).not.toHaveAttribute("variant");
  });

  it.each(["primary", "secondary", "danger"] as const)(
    "draws a border around %s, grey when disabled in forced colours",
    (variant) => {
      // Without the width, `danger` and the dashed disabled edge are invisible.
      expect(buttonClass(variant).split(" ")).toEqual(
        expect.arrayContaining([
          "border-2",
          "forced-colors:disabled:border-[GrayText]",
          "forced-colors:disabled:text-[GrayText]",
          "forced-colors:aria-disabled:border-[GrayText]",
          "forced-colors:aria-disabled:text-[GrayText]",
        ]),
      );
    },
  );

  it("gives the danger variant no fill", () => {
    expect(buttonClass("danger")).not.toMatch(/(^| )bg-/);
  });

  it.each(["primary", "secondary", "danger"] as const)(
    "draws both disabled states of %s the same, without opacity or hover",
    (variant) => {
      const classes = buttonClass(variant).split(" ");
      const state = (prefix: string) =>
        classes
          .filter((name) => name.startsWith(prefix))
          .map((name) => name.slice(prefix.length));

      expect(state("disabled:")).toEqual(DISABLED_LOOK);
      expect(state("aria-disabled:")).toEqual(DISABLED_LOOK);
      expect(state("forced-colors:disabled:")).toEqual(
        state("forced-colors:aria-disabled:"),
      );
      expect(classes.filter((name) => name.includes("opacity"))).toEqual([]);
      for (const name of classes.filter((name) => name.includes("hover:"))) {
        expect(name).toMatch(/^not-disabled:not-aria-disabled:hover:/);
      }
    },
  );

  it("lends its look to a link", () => {
    render(
      <>
        <Button variant="secondary">Zapisz</Button>
        <a href="/" className={buttonClass("secondary")}>
          Wróć
        </a>
      </>,
    );
    expect(screen.getByRole("link").className).toBe(
      screen.getByRole("button").className.trim(),
    );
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
