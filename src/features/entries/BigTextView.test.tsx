import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BigText } from "./BigTextView";

const CLASS = "[--big-max:5rem]";

describe("BigText", () => {
  it("reads as one text, with the prefix in the same element", () => {
    const { container } = render(
      <BigText text="do 5000 zł" className={CLASS} />,
    );
    const paragraph = container.querySelector("p")!;
    expect(paragraph.textContent).toBe("do 5000\u00a0zł");
    expect(screen.getByText("do", { exact: false, selector: "span" })).not.toBe(
      paragraph,
    );
  });

  it("sits in its own query container, which takes the caller's classes", () => {
    const { container } = render(<BigText text="x" className={CLASS} />);
    expect(container.firstElementChild?.className).toBe(`@container ${CLASS}`);
  });

  it.each([
    ["5000 zł", "min(var(--big-max),100cqi/var(--big-em))", "3.85"],
    [
      "a text of seventeen",
      "min(0.6*var(--big-max),100cqi/var(--big-em))",
      "7.5",
    ],
    ["x".repeat(41), "text-[length:1.125rem]", ""],
  ])("sizes %s", (text, size, em) => {
    const { container } = render(<BigText text={text} className={CLASS} />);
    const paragraph = container.querySelector("p")!;
    expect(paragraph.className).toContain(size);
    expect(paragraph.className).toContain("wrap-anywhere");
    expect(paragraph.style.getPropertyValue("--big-em").slice(0, 4)).toBe(em);
  });

  it("marks up a date, prefix included", () => {
    const { container } = render(
      <BigText text="Do 18 stycznia" dateTime="2027-01-18" className={CLASS} />,
    );
    const time = container.querySelector("time")!;
    expect(time.getAttribute("dateTime")).toBe("2027-01-18");
    expect(time.textContent).toBe("Do 18 stycznia");
  });

  it("renders no time element for a text that is no date", () => {
    const { container } = render(
      <BigText text="Bez terminu" className={CLASS} />,
    );
    expect(container.querySelector("time")).toBeNull();
  });
});
