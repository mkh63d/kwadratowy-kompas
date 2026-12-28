import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { Field } from "./Field";
import { Input } from "./Input";
import { Select } from "./Select";
import { Textarea } from "./Textarea";

const CONTROLS = [
  ["Input", <Input />, "INPUT"],
  ["Textarea", <Textarea />, "TEXTAREA"],
  [
    "Select",
    <Select>
      <option>Konkurs</option>
    </Select>,
    "SELECT",
  ],
] as const;

describe.each(CONTROLS)("Field with %s", (_, control, tag) => {
  it("labels the control, also by click", async () => {
    render(<Field label="Tytuł">{control}</Field>);
    const element = screen.getByLabelText("Tytuł");
    expect(element.tagName).toBe(tag);
    expect(element).not.toHaveAttribute("aria-describedby");
    expect(element).not.toHaveAttribute("aria-invalid");

    await userEvent.click(screen.getByText("Tytuł"));
    expect(element).toHaveFocus();
  });

  it("describes the control with the hint without marking it invalid", () => {
    render(
      <Field label="Tytuł" hint="Krótko">
        {control}
      </Field>,
    );
    const element = screen.getByLabelText("Tytuł");
    expect(element).toHaveAccessibleDescription("Krótko");
    expect(element).not.toHaveAttribute("aria-invalid");
  });

  it("shows the error, describes the control with it and marks it invalid", () => {
    const { rerender } = render(
      <Field label="Tytuł" hint="Krótko" error="Podaj tytuł">
        {control}
      </Field>,
    );
    const element = screen.getByLabelText("Tytuł");
    expect(screen.getByText("Podaj tytuł")).toBeVisible();
    expect(element).toHaveAccessibleDescription("Krótko Podaj tytuł");
    expect(element).toHaveAttribute("aria-invalid", "true");

    rerender(
      <Field label="Tytuł" hint="Krótko" error="">
        {control}
      </Field>,
    );
    expect(element).toHaveAccessibleDescription("Krótko");
    expect(element).not.toHaveAttribute("aria-invalid");
  });
});

describe("Field", () => {
  it("gives every field its own id", () => {
    render(
      <>
        <Field label="Od" error="Błąd od">
          <Input />
        </Field>
        <Field label="Do" error="Błąd do">
          <Input />
        </Field>
      </>,
    );
    expect(screen.getByLabelText("Od")).toHaveAccessibleDescription("Błąd od");
    expect(screen.getByLabelText("Do")).toHaveAccessibleDescription("Błąd do");
  });

  it("lets the caller focus each control through a ref", () => {
    const input = createRef<HTMLInputElement>();
    const textarea = createRef<HTMLTextAreaElement>();
    const select = createRef<HTMLSelectElement>();
    render(
      <>
        <Field label="Tytuł">
          <Input ref={input} />
        </Field>
        <Field label="Opis">
          <Textarea ref={textarea} />
        </Field>
        <Field label="Typ">
          <Select ref={select} />
        </Field>
      </>,
    );

    for (const [ref, label] of [
      [input, "Tytuł"],
      [textarea, "Opis"],
      [select, "Typ"],
    ] as const) {
      ref.current?.focus();
      expect(screen.getByLabelText(label)).toHaveFocus();
    }
  });

  it("keeps the caller's own description", () => {
    render(
      <>
        <p id="extra">Czas w Warszawie</p>
        <Field label="Od" hint="Opcjonalnie">
          <Input aria-describedby="extra" />
        </Field>
      </>,
    );
    expect(screen.getByLabelText("Od")).toHaveAccessibleDescription(
      "Opcjonalnie Czas w Warszawie",
    );
  });

  it("leaves a control outside a field as the caller wrote it", () => {
    render(<Input id="q" aria-label="Szukaj" aria-invalid="true" />);
    const input = screen.getByRole("textbox", { name: "Szukaj" });
    expect(input).toHaveAttribute("id", "q");
    expect(input).toHaveAttribute("aria-invalid", "true");
  });
});
