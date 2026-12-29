import { useLayoutEffect, type RefObject } from "react";

// The CSS value covers one row; a menu that wraps makes the sticky header taller.
export function useHeaderHeight(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const header = ref.current;
    if (!header || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const update = () => {
      if (getComputedStyle(header).position === "sticky") {
        const { height } = header.getBoundingClientRect();
        root.style.setProperty("--header-height", `${height}px`);
      } else {
        root.style.removeProperty("--header-height");
      }
    };
    const observer = new ResizeObserver(update);
    observer.observe(header);
    // Turning static at a breakpoint need not change the size.
    window.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      root.style.removeProperty("--header-height");
    };
  }, [ref]);
}
