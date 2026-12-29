import { useLayoutEffect, useRef, type ReactNode } from "react";

const HEIGHT = "--sticky-status-height";

// A new message can appear on top of the element that already has the focus.
function uncoverFocus(strip: HTMLElement) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || strip.contains(focused)) return;
  const cover = strip.getBoundingClientRect();
  const box = focused.getBoundingClientRect();
  if (box.top < cover.bottom && box.bottom > cover.top) {
    focused.scrollIntoView({ block: "nearest" });
  }
}

/**
 * The result of an action, kept in view below the header. `scroll-padding-top`
 * counts its height, so that the focus never lands under it.
 */
export function StickyStatus({ children }: { children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  const shown = useRef("");

  const measure = () => {
    const { height } = strip.current!.getBoundingClientRect();
    document.documentElement.style.setProperty(HEIGHT, `${height}px`);
  };

  // No dependencies: it has to run before a later sibling moves the focus.
  useLayoutEffect(() => {
    measure();
    const text = strip.current!.textContent;
    if (text && text !== shown.current) uncoverFocus(strip.current!);
    shown.current = text;
  });

  useLayoutEffect(() => {
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(strip.current!);
    return () => {
      observer?.disconnect();
      document.documentElement.style.removeProperty(HEIGHT);
    };
  }, []);

  return (
    <div
      ref={strip}
      role="status"
      className="bg-canvas sticky top-(--header-height) z-5 space-y-1 text-sm wrap-anywhere"
    >
      {children}
    </div>
  );
}
