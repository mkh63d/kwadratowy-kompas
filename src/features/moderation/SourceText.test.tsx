import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SourceText } from "./SourceText";

const height = () =>
  document.documentElement.style.getPropertyValue("--sticky-status-height");

let observed: (() => void)[] = [];
let stripHeight = 0;
let fieldTop = 0;
const scroll = vi.fn();

const resizeStrip = (to: number) => {
  stripHeight = to;
  observed.forEach((callback) => callback());
};

function Screen({ erased = false }) {
  const [open, setOpen] = useState(false);
  return (
    <form>
      {!erased && (
        <SourceText text="Nabór" open={open} onOpenChange={setOpen} />
      )}
      <input aria-label="Organizator" />
    </form>
  );
}

const toggle = () => screen.getByRole("button", { name: "Pokaż tekst źródła" });
const field = () => screen.getByRole("textbox", { name: "Organizator" });
const panel = () => screen.queryByRole("region", { name: "Tekst źródła" });

beforeEach(() => {
  observed = [];
  stripHeight = 72;
  fieldTop = 300;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe() {
        observed.push(this.callback);
      }
      disconnect() {
        observed = observed.filter((other) => other !== this.callback);
      }
    },
  );
  // The strip is stuck at the top; the field sits where `fieldTop` says.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return this.tagName === "INPUT"
        ? new DOMRect(0, fieldTop, 300, 48)
        : new DOMRect(0, 0, 300, stripHeight);
    },
  );
  HTMLElement.prototype.scrollIntoView = scroll;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  scroll.mockReset();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

describe("a change of size", () => {
  function focusField() {
    const view = render(<Screen />);
    field().focus();
    return view;
  }

  it("uncovers the focused field when the strip grows over it", () => {
    focusField();

    resizeStrip(328);

    expect(height()).toBe("328px");
    expect(scroll.mock.contexts).toStrictEqual([field()]);
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("uncovers it when a resized window moves it under the strip", () => {
    focusField();
    fieldTop = 20;

    fireEvent(window, new Event("resize"));

    expect(scroll.mock.contexts).toStrictEqual([field()]);
  });

  it("does not scroll when nothing is covered", () => {
    focusField();

    resizeStrip(200);
    fireEvent(window, new Event("resize"));

    expect(scroll).not.toHaveBeenCalled();
  });

  it("leaves a field that the reader scrolled under the strip", () => {
    focusField();
    fieldTop = 20;
    fireEvent.scroll(window);

    resizeStrip(100);
    fireEvent(window, new Event("resize"));

    expect(scroll).not.toHaveBeenCalled();
  });

  it("is no longer watched once the text is gone", () => {
    const view = focusField();
    view.rerender(<Screen erased />);
    fieldTop = 0;

    fireEvent(window, new Event("resize"));

    expect(observed).toStrictEqual([]);
    expect(scroll).not.toHaveBeenCalled();
    expect(height()).toBe("");
  });
});

describe("the button and the text", () => {
  it("takes the focus on a click, which Safari does not give", () => {
    render(<Screen />);
    field().focus();

    fireEvent.click(toggle());

    expect(toggle()).toHaveFocus();
  });

  it("leaves an Escape that something else has used", () => {
    render(<Screen />);
    fireEvent.click(toggle());
    const used = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    used.preventDefault();

    fireEvent(field(), used);

    expect(panel()).toBeInTheDocument();
  });

  it("stops listening to keys once closed", () => {
    const failed = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener("error", failed);
    render(<Screen />);
    fireEvent.click(toggle());
    fireEvent.click(toggle());

    fireEvent.keyDown(field(), { key: "Escape" });

    expect(failed).not.toHaveBeenCalled();
    window.removeEventListener("error", failed);
  });

  it.each(["button", "text"])(
    "gives the focus to the form when it is erased from the %s",
    (from) => {
      const view = render(<Screen />);
      fireEvent.click(toggle());
      if (from === "text") panel()!.focus();

      view.rerender(<Screen erased />);

      expect(field()).toHaveFocus();
    },
  );
});
