import { act, render, screen } from "@testing-library/react";
import { StrictMode, useState } from "react";
import {
  createMemoryRouter,
  RouterProvider,
  useParams,
  useSearchParams,
} from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The component remembers whether a page was already opened, so each test loads it anew.
let PageHeading: typeof import("./PageHeading").PageHeading;

beforeEach(async () => {
  vi.resetModules();
  ({ PageHeading } = await import("./PageHeading"));
});

function Entry() {
  const { id } = useParams();
  return <PageHeading title={`Wpis ${id}`} />;
}

function Home() {
  const [round, setRound] = useState(0);
  return (
    <>
      <PageHeading key={round} title="Start" />
      <input aria-label="Szukaj" />
      <button onClick={() => setRound(round + 1)}>Odśwież</button>
    </>
  );
}

// The heading sits elsewhere in the tree once there is a query, so it remounts.
function Search() {
  const [params] = useSearchParams();
  const title = <PageHeading title="Wyniki" />;
  return (
    <>
      {params.has("q") ? <div>{title}</div> : title}
      <input aria-label="Fraza" />
    </>
  );
}

function open(path = "/") {
  const router = createMemoryRouter(
    [
      { path: "/", element: <Home /> },
      { path: "/newsy", element: <PageHeading title="Newsy" /> },
      { path: "/w/:id", element: <Entry /> },
      { path: "/s", element: <Search /> },
      { path: "/app", element: <PageHeading title="Kwadratowy Kompas" /> },
      { path: "/plain", element: <h1>Bez komponentu</h1> },
    ],
    { initialEntries: [path] },
  );
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  // The overloads of `navigate` take a path or a history delta, not their union.
  return (to: string | number) => act(() => router.navigate(to as string));
}

const heading = () => screen.getByRole("heading", { level: 1 });

describe("PageHeading", () => {
  it("sets the document title and leaves focus alone on first load", () => {
    open();
    expect(document.title).toBe("Start · Kwadratowy Kompas");
    expect(document.body).toHaveFocus();
  });

  it("moves focus and the title to each page that is opened", async () => {
    const go = open();
    await go("/newsy");
    expect(heading()).toHaveFocus();
    expect(document.title).toBe("Newsy · Kwadratowy Kompas");

    await go(-1);
    expect(heading()).toHaveFocus();
    expect(document.title).toBe("Start · Kwadratowy Kompas");
  });

  it("moves focus when the same screen shows another record", async () => {
    const go = open("/w/1");
    await go("/w/2");
    expect(heading()).toHaveFocus();
    expect(document.title).toBe("Wpis 2 · Kwadratowy Kompas");
  });

  it("keeps focus in a field while the query string changes", async () => {
    const go = open();
    const search = screen.getByRole("textbox", { name: "Szukaj" });
    search.focus();
    await go("/?q=a");
    await go("/?q=ab");
    expect(search).toHaveFocus();
  });

  it("does not take focus when it remounts on the same page", async () => {
    const go = open();
    await go("/?q=a");
    const button = screen.getByRole("button", { name: "Odśwież" });
    button.focus();
    act(() => button.click());
    expect(button).toHaveFocus();
  });

  it("keeps focus when a new query string remounts the heading", async () => {
    const go = open("/s");
    const search = screen.getByRole("textbox", { name: "Fraza" });
    search.focus();
    await go("/s?q=a");
    expect(search).toHaveFocus();
  });

  it("moves focus on going back from a page without a heading", async () => {
    const go = open("/newsy");
    await go("/plain");
    await go(-1);
    expect(heading()).toHaveFocus();
  });

  it("moves focus when the first page with a heading is navigated to", async () => {
    const go = open("/plain");
    await go("/newsy");
    expect(heading()).toHaveFocus();
  });

  it("leaves no stale title on a page without a heading", async () => {
    const go = open("/newsy");
    await go("/plain");
    expect(document.title).toBe("Kwadratowy Kompas");
  });

  it("does not repeat the app name in the title", () => {
    open("/app");
    expect(document.title).toBe("Kwadratowy Kompas");
  });
});
