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

  it.each([
    ["above the window", -500],
    ["below the window", 5000],
  ])("does not scroll for a field %s that the form moves", (_, top) => {
    const { form, at } = page(top);
    const settle = holdFocus(form)!;
    at.field = top + 80;
    settle();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("holds the field's place when the focused button under it goes", () => {
    document.body.innerHTML = `<form><div data-unit="title"><input /><button>Zgadza się</button></div></form>`;
    const form = document.querySelector("form")!;
    const input = form.querySelector("input")!;
    const button = form.querySelector("button")!;
    let top = 100;
    box(input, () => top);
    box(button, () => (button.isConnected ? 150 : 0));
    vi.stubGlobal("scrollBy", vi.fn());
    button.focus();

    const settle = holdFocus(form)!;
    top = 130;
    button.remove();
    settle();

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
      top: 30,
      behavior: "instant",
    });
    expect(input).toHaveFocus();
  });

  it("does not scroll for a focused element that the change removed", () => {
    document.body.innerHTML = `<form><button>Tytuł</button></form>`;
    const form = document.querySelector("form")!;
    const button = form.querySelector("button")!;
    box(button, () => (button.isConnected ? 300 : 0));
    vi.stubGlobal("scrollBy", vi.fn());
    button.focus();

    const settle = holdFocus(form)!;
    button.remove();
    settle();

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("does nothing without the focus in the form", () => {
    const { form, input } = page(100);
    input.blur();
    expect(holdFocus(form)).toBeUndefined();
  });
});
