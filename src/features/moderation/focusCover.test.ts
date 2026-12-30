import { afterEach, describe, expect, it, vi } from "vitest";
import { holdFocus } from "./focusCover";

// jsdom lays nothing out: each box is where the test says.
function box(element: Element, top: () => number) {
  vi.spyOn(element, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, top(), 100, 40),
  );
}

function page(fieldTop: number) {
  document.body.innerHTML = `<form><div data-strip></div><input /></form>`;
  const form = document.querySelector("form")!;
  const input = form.querySelector("input")!;
  const at = { field: fieldTop, strip: 40 };
  box(input, () => at.field);
  const strip = form.querySelector("[data-strip]")!;
  vi.spyOn(strip, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, 100, at.strip),
  );
  const scrolled = vi.fn();
  input.scrollIntoView = scrolled;
  vi.stubGlobal("scrollBy", vi.fn());
  input.focus();
  return { form, input, at, scrolled };
}

describe("holdFocus", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("uncovers a field that the change has put under the source text", () => {
    const { form, at, scrolled } = page(100);
    const settle = holdFocus(form)!;
    at.strip = 120;
    settle();
    expect(scrolled).toHaveBeenCalledOnce();
  });

  it.each([
    ["under the source text already", 20],
    ["above the window", -500],
    ["below the window", 5000],
  ])("leaves a field that was %s", (_, top) => {
    const { form, at, scrolled } = page(top);
    const settle = holdFocus(form)!;
    at.strip = 6000;
    settle();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("does nothing without the focus in the form", () => {
    const { form, input } = page(100);
    input.blur();
    expect(holdFocus(form)).toBeUndefined();
  });
});
