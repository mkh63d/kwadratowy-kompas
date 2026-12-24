import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "./Providers";

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("convex/react", () => ({
  ConvexReactClient: class {
    constructor(url: string) {
      mocks.createClient(url);
    }
  },
}));

vi.mock("@convex-dev/auth/react", () => ({
  ConvexAuthProvider: ({ children }: { children: ReactNode }) => (
    <div data-testid="auth-provider">{children}</div>
  ),
}));

describe("Providers", () => {
  beforeEach(() => {
    mocks.createClient.mockClear();
  });

  it("creates no Convex client offline", () => {
    render(<Providers convexUrl={undefined}>child</Providers>);
    expect(screen.getByText("child")).toBeInTheDocument();
    expect(screen.queryByTestId("auth-provider")).not.toBeInTheDocument();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("wraps the app in the auth provider online", () => {
    render(
      <Providers convexUrl="https://example.convex.cloud">child</Providers>,
    );
    expect(screen.getByTestId("auth-provider")).toHaveTextContent("child");
    expect(mocks.createClient).toHaveBeenCalledExactlyOnceWith(
      "https://example.convex.cloud",
    );
  });
});
