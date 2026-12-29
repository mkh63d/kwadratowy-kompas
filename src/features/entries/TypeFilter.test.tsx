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
  render(<RouterProvider router={router} />);
  return router;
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
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(
      () => width,
    );
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(700);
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
});
