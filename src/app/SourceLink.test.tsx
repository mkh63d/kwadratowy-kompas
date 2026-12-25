import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SourceLink } from "./SourceLink";

const REPOSITORY = "https://github.com/mkh63d/kwadratowy-kompas";

function renderedHref(commitSha: string) {
  vi.stubEnv("VITE_COMMIT_SHA", commitSha);
  render(<SourceLink />);
  return screen
    .getByRole("link", { name: "Kod źródłowy" })
    .getAttribute("href");
}

describe("SourceLink", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("links to the repository when no commit is set", () => {
    expect(renderedHref("")).toBe(REPOSITORY);
  });

  it.each(["8cbcc8e", "8cbcc8e0123456789abcdef0123456789abcdef0"])(
    "links to the tree of commit %s",
    (sha) => {
      expect(renderedHref(sha)).toBe(`${REPOSITORY}/tree/${sha}`);
    },
  );

  it.each([
    "main",
    "abc123",
    "../../../evil/repo",
    "8cbcc8e?tab=x",
    "8cbcc8e/../..",
    "a".repeat(41),
  ])("ignores the non-SHA value %s", (value) => {
    expect(renderedHref(value)).toBe(REPOSITORY);
  });
});
