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

  const paragraphClass =
    "leading-[0] font-extrabold tracking-[-0.04em] wrap-anywhere";
  const prefixClass =
    "text-[length:max(1rem,0.3em)] leading-[1.2] tracking-[-0.04em] whitespace-pre after:content-['\\A']";

  it.each([
    [
      "do 5000 zł",
      "text-[length:max(1rem,min(var(--big-max),100cqi/var(--big-em)))]",
      "leading-[1.04]",
      "3.90",
    ],
    [
      "do 5000 zł na drużynę",
      "text-[length:max(1rem,min(0.6*var(--big-max),100cqi/var(--big-em)))]",
      "leading-[1.04]",
      "7.50",
    ],
    [
      `do 1${"x".repeat(40)}`,
      "text-[length:1.125rem]",
      "leading-[1.15]",
      undefined,
    ],
  ])("sizes %s", (text, size, lineHeight, em) => {
    const { container } = render(<BigText text={text} className={CLASS} />);
    const paragraph = container.querySelector("p")!;
    expect(
      [paragraph, ...paragraph.querySelectorAll("span")].map(
        (element) => element.className,
      ),
    ).toEqual([`${paragraphClass} ${size}`, prefixClass, lineHeight]);
    const width = paragraph.style.getPropertyValue("--big-em");
    expect(width ? Number(width).toFixed(2) : undefined).toBe(em);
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
