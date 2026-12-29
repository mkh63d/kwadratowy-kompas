import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNow } from "./useNow";

describe("useNow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("follows the clock and leaves no timer behind", () => {
    const { result, unmount } = renderHook(useNow);
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current).toBe(31_000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("catches up as soon as the tab is shown again", () => {
    const { result } = renderHook(useNow);
    vi.setSystemTime(90_000);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(90_000);
  });
});
