import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StickyStatus } from "./StickyStatus";

const height = () =>
  document.documentElement.style.getPropertyValue("--sticky-status-height");

// The strip covers 56px–100px of the window; the button sits where `top` says.
function layout(top: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return this.getAttribute("role") === "status"
        ? new DOMRect(0, 56, 300, this.textContent ? 44 : 0)
        : new DOMRect(0, top, 100, 48);
    },
  );
}

function Screen({ message }: { message?: string }) {
  return (
    <>
      <StickyStatus>{message && <p>{message}</p>}</StickyStatus>
      <button type="button">Odrzuć</button>
    </>
  );
}

function renderFocused(top: number) {
  layout(top);
  const scroll = vi.fn();
  HTMLElement.prototype.scrollIntoView = scroll;
  const view = render(<Screen />);
  screen.getByRole("button").focus();
  return { ...view, scroll };
}

describe("StickyStatus", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });

  it("publishes its height while it is mounted", () => {
    layout(300);
    const view = render(<Screen />);
    expect(height()).toBe("0px");

    view.rerender(<Screen message="Pozycja odrzucona." />);
    expect(height()).toBe("44px");

    view.unmount();
    expect(height()).toBe("");
  });

  it("scrolls a focused element out from under a new message, once", () => {
    const { rerender, scroll } = renderFocused(60);

    rerender(<Screen message="Pozycja odrzucona." />);
    rerender(<Screen message="Pozycja odrzucona." />);

    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("leaves the page alone when the focused element is clear of it", () => {
    const { rerender, scroll } = renderFocused(300);

    rerender(<Screen message="Pozycja odrzucona." />);

    expect(scroll).not.toHaveBeenCalled();
  });
});
