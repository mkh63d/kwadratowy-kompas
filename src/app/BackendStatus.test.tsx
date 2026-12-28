import { act, render, screen } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendStatus } from "./BackendStatus";

type Queries = Record<string, { query: FunctionReference<"query"> }>;

const mocks = vi.hoisted(() => ({
  useQueries: vi.fn<(queries: Queries) => Record<string, unknown>>(),
  isWebSocketConnected: true,
}));

vi.mock("convex/react", () => ({
  useQueries: mocks.useQueries,
  useConvexConnectionState: () => ({
    isWebSocketConnected: mocks.isWebSocketConnected,
  }),
}));

const BANNER = /Nie możemy połączyć się z serwerem/;

function answerWith(ping: unknown) {
  mocks.useQueries.mockReturnValue({ ping });
}

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("BackendStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    answerWith(undefined);
    mocks.isWebSocketConnected = true;
  });

  afterEach(() => {
    vi.useRealTimers();
    mocks.useQueries.mockReset();
  });

  it("asks the health ping", () => {
    render(<BackendStatus />);
    const [queries] = mocks.useQueries.mock.lastCall!;
    expect(getFunctionName(queries.ping!.query)).toBe("health/queries:ping");
  });

  it("shows the banner only after 10 s without an answer", () => {
    render(<BackendStatus />);
    wait(9_999);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
    wait(1);
    expect(screen.getByRole("status")).toHaveTextContent(BANNER);
    expect(document.body).toHaveFocus();
  });

  it("has an empty live region before the banner appears", () => {
    render(<BackendStatus />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("never shows the banner when the answer arrives in time", () => {
    const { rerender } = render(<BackendStatus />);
    wait(9_000);
    answerWith({ ok: true });
    rerender(<BackendStatus />);
    wait(60_000);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
  });

  it("hides the banner when a late answer arrives", () => {
    const { rerender } = render(<BackendStatus />);
    wait(10_000);
    expect(screen.getByText(BANNER)).toBeInTheDocument();
    answerWith({ ok: true });
    rerender(<BackendStatus />);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
  });

  function renderAnswered() {
    answerWith({ ok: true });
    const view = render(<BackendStatus />);
    return (connected: boolean) => {
      mocks.isWebSocketConnected = connected;
      view.rerender(<BackendStatus />);
    };
  }

  it("shows the banner after 10 s without a connection and hides it on reconnect", () => {
    const setConnected = renderAnswered();
    wait(60_000);
    setConnected(false);
    wait(9_999);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
    wait(1);
    expect(screen.getByRole("status")).toHaveTextContent(BANNER);
    setConnected(true);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
  });

  it("gives every new disconnect its own 10 s", () => {
    const setConnected = renderAnswered();
    setConnected(false);
    wait(10_000);
    setConnected(true);
    setConnected(false);
    wait(9_999);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
    wait(1);
    expect(screen.getByText(BANNER)).toBeInTheDocument();
  });

  it("stays quiet when the connection returns in time", () => {
    const setConnected = renderAnswered();
    setConnected(false);
    wait(9_000);
    setConnected(true);
    wait(60_000);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
  });

  it("drops the timer of a disconnect that ended early", () => {
    const setConnected = renderAnswered();
    setConnected(false);
    wait(9_000);
    setConnected(true);
    setConnected(false);
    wait(9_999);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
  });

  it("leaves no timer behind after unmount", () => {
    const { unmount } = render(<BackendStatus />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("treats a failing ping as no answer instead of crashing", () => {
    answerWith(new Error("Could not find public function"));
    render(<BackendStatus />);
    wait(10_000);
    expect(screen.getByText(BANNER)).toBeInTheDocument();
  });
});
