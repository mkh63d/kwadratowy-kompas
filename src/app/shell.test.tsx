import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRoutes, collectFeatures } from "./router";

vi.mock("../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const features = collectFeatures({
  "../features/demo/feature.tsx": {
    default: {
      path: "/newsy",
      navLabel: "Newsy",
      order: 1,
      element: <h1>News page</h1>,
    },
  },
});

function open(path = "/") {
  const router = createMemoryRouter(buildRoutes(features, true), {
    initialEntries: [path],
  });
  return { router, ...render(<RouterProvider router={router} />) };
}

const menu = () =>
  within(screen.getByRole("navigation", { name: "Główna nawigacja" }));
const item = (name: string) => menu().getByRole("link", { name });
const skipLink = () => screen.getByRole("link", { name: "Przejdź do treści" });

describe("menu", () => {
  it("marks the current item only", async () => {
    const { router } = open();
    expect(item("Start")).toHaveAttribute("aria-current", "page");
    expect(item("Newsy")).not.toHaveAttribute("aria-current");

    await act(() => router.navigate("/newsy"));
    expect(item("Newsy")).toHaveAttribute("aria-current", "page");
    expect(item("Start")).not.toHaveAttribute("aria-current");
  });

  it("has the sign as a named link home, without text", () => {
    open("/newsy");
    const sign = screen.getByRole("link", { name: "Kwadratowy Kompas" });
    expect(sign).toHaveAttribute("href", "/");
    expect(sign).toHaveTextContent("");
    expect(sign).not.toHaveAttribute("aria-current");
  });
});

describe("skip link", () => {
  it("is the first link and moves focus to main without navigating", async () => {
    const { router } = open();
    expect(screen.getAllByRole("link")[0]).toBe(skipLink());

    for (const path of ["/", "/newsy"]) {
      await act(() => router.navigate(path));
      const { location } = router.state;
      const entries = window.history.length;
      skipLink().focus();

      expect(fireEvent.click(skipLink())).toBe(false);
      expect(screen.getByRole("main")).toHaveFocus();
      expect(router.state.location).toBe(location);
      expect(window.history.length).toBe(entries);
      expect(window.location.hash).toBe("");
    }
  });

  it("points at main", () => {
    open();
    expect(skipLink()).toHaveAttribute(
      "href",
      `#${screen.getByRole("main").id}`,
    );
  });

  it("makes main focusable only until the focus or the pointer moves on", () => {
    open();
    const main = screen.getByRole("main");
    expect(main).not.toHaveAttribute("tabindex");

    fireEvent.click(skipLink());
    expect(main).toHaveAttribute("tabindex", "-1");
    // Another window in front: the blur event comes, the element stays active.
    fireEvent.blur(main);
    expect(main).toHaveAttribute("tabindex");
    act(() => item("Newsy").focus());
    expect(main).not.toHaveAttribute("tabindex");

    for (let i = 0; i < 2; i++) fireEvent.click(skipLink());
    expect(main).toHaveFocus();
    fireEvent.pointerDown(screen.getByRole("heading", { level: 1 }));
    expect(main).not.toHaveAttribute("tabindex");
  });

  it("scrolls the start of main into view", () => {
    open();
    const main = screen.getByRole("main");
    const scrollIntoView = vi.fn();
    main.scrollIntoView = scrollIntoView;
    fireEvent.click(skipLink());
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });
});

describe("--header-height", () => {
  const root = document.documentElement;
  const headerHeight = () => root.style.getPropertyValue("--header-height");

  function stubHeader(position: string, height: number) {
    const rendered = { position, height };
    let notify = () => {};
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      () => ({ position: rendered.position }) as CSSStyleDeclaration,
    );
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ height: rendered.height }) as DOMRect,
    );
    const resize = () => act(() => notify());
    return { rendered, resize, observe, disconnect };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("follows the sticky header, and is left to CSS once it is static", () => {
    const { rendered, resize, observe, disconnect } = stubHeader("sticky", 56);
    const { unmount } = open();
    expect(headerHeight()).toBe("56px");
    expect(observe).toHaveBeenCalledWith(screen.getByRole("banner"));

    rendered.height = 104;
    resize();
    expect(headerHeight()).toBe("104px");

    rendered.position = "static";
    fireEvent(window, new Event("resize"));
    expect(headerHeight()).toBe("");

    rendered.position = "sticky";
    fireEvent(window, new Event("resize"));
    unmount();
    expect(headerHeight()).toBe("");
    expect(disconnect).toHaveBeenCalled();
    fireEvent(window, new Event("resize"));
    expect(headerHeight()).toBe("");
  });
});
