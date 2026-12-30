import { useLayoutEffect, type RefObject } from "react";

const HEIGHT = "--sticky-status-height";

export function measure(strip: HTMLElement) {
  const { height } = strip.getBoundingClientRect();
  document.documentElement.style.setProperty(HEIGHT, `${height}px`);
}

/** Publishes the height of a stuck strip, which `scroll-padding-top` counts. One strip per page. */
export function useStickyHeight(strip: RefObject<HTMLElement | null>) {
  // No dependencies: it has to run before a later sibling moves the focus.
  useLayoutEffect(() => measure(strip.current!));

  useLayoutEffect(() => {
    const own = strip.current!;
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => measure(own));
    observer?.observe(own);
    return () => {
      observer?.disconnect();
      document.documentElement.style.removeProperty(HEIGHT);
    };
  }, [strip]);
}
