import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import {
  createMemoryRouter,
  RouterProvider,
  useSearchParams,
} from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseOpportunityType } from "./labels";
import { TypeFilter } from "./TypeFilter";

const LABELS = [
  "Wszystkie",
  "Dofinansowanie",
  "Konkurs",
  "Hackathon",
  "Szkolenie",
  "Wydarzenie",
  "Ogłoszenie",
];

// jsdom has no layout: a row of 100 px pills with no gap, moved by `scrollLeft`.
function rect(left: number, width: number) {
  return { left, right: left + width } as DOMRect;
}

let scrolled = 0;
let width = 300;
let content = 700;

function open(path: string) {
  const router = createMemoryRouter([{ path: "/", Component: Filter }], {
    initialEntries: [path],
  });
  function Filter() {
    const [params] = useSearchParams();
    return (
      <TypeFilter
        selected={parseOpportunityType(params.get("typ"))}
        allRef={createRef<HTMLAnchorElement>()}
      />
    );
  }
  const view = render(<RouterProvider router={router} />);
  return Object.assign(router, { view });
}

const pill = (name: string) => screen.getByRole("link", { name });
const focusFromKeyboard = (element: HTMLElement, visible: boolean) => {
  vi.spyOn(element, "matches").mockReturnValue(visible);
  fireEvent.focus(element);
};

describe("type filter row", () => {
  beforeEach(() => {
    scrolled = 0;
    width = 350;
    content = 700;
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(
      () => width,
    );
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(
      () => content,
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const index = LABELS.indexOf(this.textContent ?? "");
        return index < 0 ? rect(0, width) : rect(index * 100 - scrolled, 100);
      },
    );
    vi.spyOn(Element.prototype, "scrollLeft", "get").mockImplementation(
      () => scrolled,
    );
    vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation(
      (value) => {
        scrolled = value;
      },
    );
  });

  afterEach(() => {
    Reflect.deleteProperty(document, "fonts");
    vi.restoreAllMocks();
  });

  it("brings the current pill into view on the first load", () => {
    open("/?typ=ogloszenie");
    expect(scrolled).toBe(700 - 350 + 24);
  });

  it("follows the current pill both ways, Back included", async () => {
    const router = open("/");
    await act(() => router.navigate("/?typ=szkolenie"));
    expect(scrolled).toBe(500 - 350 + 24);
    await act(() => router.navigate(-1));
    expect(scrolled).toBe(-24);
  });

  it("brings a pill focused by keyboard into view", () => {
    open("/");
    const before = scrolled;
    focusFromKeyboard(pill("Hackathon"), true);
    expect(before).not.toBe(scrolled);
    expect(scrolled).toBe(400 - 350 + 24);
  });

  it("leaves a pill focused by a pointer where it is", () => {
    open("/");
    const before = scrolled;
    focusFromKeyboard(pill("Hackathon"), false);
    expect(scrolled).toBe(before);
  });

  const gap = () =>
    screen.getByRole("navigation").firstElementChild as HTMLElement;

  it("leaves the gap alone when a pill is already cut", () => {
    open("/");
    expect(gap().style.columnGap).toBe("");
  });

  it.each([
    [300, "8px"],
    [310, "13px"],
    [390, "2px"],
  ])("widens the gap when a pill ends at the edge (%s px)", (size, value) => {
    width = size;
    open("/");
    expect(gap().style.columnGap).toBe(value);
  });

  it("measures again when the window is resized", () => {
    open("/");
    width = 300;
    fireEvent(window, new Event("resize"));
    expect(gap().style.columnGap).toBe("8px");
  });

  const row = () => gap();
  const resize = (size: number) => {
    width = size;
    fireEvent(window, new Event("resize"));
  };
  const swipe = (to: number) => {
    scrolled = to;
  };
  const lateFont = () => {
    let arrive = () => {};
    const ready = new Promise<void>((done) => {
      arrive = done;
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready },
    });
    return () =>
      act(async () => {
        arrive();
        await ready;
      });
  };

  it("leaves the row alone when only the height changes", () => {
    open("/");
    scrolled = 123;
    resize(350);
    expect(scrolled).toBe(123);
  });

  it("keeps a swiped position when the width changes", () => {
    open("/");
    swipe(200);
    resize(300);
    expect(scrolled).toBe(200);
  });

  it("keeps a swiped position through a second resize", () => {
    open("/");
    swipe(200);
    resize(300);
    resize(320);
    expect(scrolled).toBe(200);
  });

  it("does not take a press without a swipe for a move", () => {
    open("/?typ=szkolenie");
    fireEvent.pointerDown(row());
    fireEvent.wheel(row());
    resize(300);
    expect(scrolled).toBe(500 - 300 + 32);
  });

  it("does not take the pull back of a widened row for a move", () => {
    open("/?typ=ogloszenie");
    // The browser cuts the position to the new end of the row.
    width = 400;
    scrolled = content - width;
    fireEvent(window, new Event("resize"));
    // 16/3 is the widened gap.
    expect(scrolled).toBeCloseTo(700 - 400 + 24 + 16 / 3);
  });

  it("ignores a fraction of a pixel", () => {
    open("/?typ=szkolenie");
    scrolled += 0.5;
    resize(300);
    expect(scrolled).toBe(500 - 300 + 32);
  });

  it("places the row as on a fresh load after a width change", () => {
    open("/?typ=szkolenie");
    resize(300);
    expect(scrolled).toBe(500 - 300 + 32);
  });

  it("forgets the swipe once the row is wrapped", () => {
    open("/?typ=ogloszenie");
    swipe(200);
    content = 800;
    resize(800);
    content = 700;
    scrolled = 0;
    resize(350);
    expect(scrolled).toBe(700 - 350 + 24);
  });

  it("places the row afresh after a resize once a new type is chosen", async () => {
    const router = open("/");
    swipe(200);
    resize(320);
    await act(() => router.navigate("/?typ=ogloszenie"));
    resize(250);
    expect(scrolled).toBe(700 - 250 + 24);
  });

  it("forgets the swipe when the type changes", async () => {
    const router = open("/");
    swipe(200);
    await act(() => router.navigate("/?typ=ogloszenie"));
    expect(scrolled).toBe(700 - 350 + 24);
    resize(300);
    expect(scrolled).toBe(700 - 300 + 32);
  });

  it("does not move the row when something else in the address changes", async () => {
    const router = open("/");
    swipe(200);
    await act(() => router.navigate("/?q=plakat"));
    expect(scrolled).toBe(200);
  });

  it.each([
    ["resize", () => resize(300)],
    ["Back", null],
  ])("keeps a keyboard-focused pill in view on %s", async (_, change) => {
    const router = open("/");
    await act(() => router.navigate("/?typ=ogloszenie"));
    act(() => pill("Konkurs").focus());
    scrolled = 0;
    if (change) change();
    else await act(() => router.navigate(-1));
    // "Konkurs" spans 200-300 px of the content.
    expect(scrolled).toBeLessThanOrEqual(200);
    expect(scrolled + width).toBeGreaterThanOrEqual(300);
  });

  it("places the row again when the web font arrives", async () => {
    const arrive = lateFont();
    open("/?typ=ogloszenie");
    width = 300;
    await arrive();
    expect(scrolled).toBe(700 - 300 + 32);
  });

  it("does not pull a swiped row back when the web font arrives", async () => {
    const arrive = lateFont();
    open("/?typ=ogloszenie");
    swipe(100);
    await arrive();
    expect(scrolled).toBe(100);
  });

  it("removes its resize listener", () => {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const view = open("/").view;
    const listener = added.mock.calls.find(([type]) => type === "resize")?.[1];
    view.unmount();
    expect(removed).toHaveBeenCalledWith("resize", listener);
  });

  it.each([
    ["a pill is cut just enough", 284],
    ["only one pill shows", 100],
  ])("leaves the gap alone when %s", (_, size) => {
    width = size;
    open("/");
    expect(gap().style.columnGap).toBe("");
  });

  it("leaves the gap alone when everything fits", () => {
    width = 300;
    content = 300;
    open("/");
    expect(gap().style.columnGap).toBe("");
  });

  it("drops the widened gap when it is no longer needed", () => {
    width = 300;
    open("/");
    resize(350);
    expect(gap().style.columnGap).toBe("");
  });

  it("counts the widened gap into the part left in sight", () => {
    width = 300;
    open("/?typ=ogloszenie");
    expect(scrolled).toBe(700 - 300 + 32);
  });

  it("shows the start of a pill wider than the row", () => {
    width = 90;
    open("/?typ=event");
    expect(scrolled).toBe(500 - 24);
  });
});
