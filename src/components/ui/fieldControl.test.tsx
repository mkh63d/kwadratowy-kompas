import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field } from "./Field";
import { Input } from "./Input";

describe("field control", () => {
  it("is tall enough to touch, with text iOS does not zoom into", () => {
    render(<Input aria-label="Tytuł" />);
    expect(screen.getByLabelText("Tytuł")).toHaveClass(
      "min-h-12",
      "text-base",
      // Native picker icons stay visible on the dark field.
      "scheme-dark",
      "disabled:border-dashed",
    );
  });
});

describe("field error state", () => {
  it("marks the message itself and the edge of the control", () => {
    render(
      <Field label="Tytuł" error="Podaj tytuł">
        <Input />
      </Field>,
    );
    expect(screen.getByText("Podaj tytuł")).toHaveClass("error-text");
    expect(screen.getByLabelText("Tytuł")).toHaveClass(
      "aria-invalid:border-fg",
      "aria-invalid:border-l-9",
    );
  });

  it.each([undefined, ""])("leaves no empty box (error: %j)", (error) => {
    const { container } = render(
      <Field label="Tytuł" error={error}>
        <Input />
      </Field>,
    );
    expect(container.querySelector(".error-text")).toBeNull();
    expect(container.querySelector("p")).toBeNull();
  });
});
