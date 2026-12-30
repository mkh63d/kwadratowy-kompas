import { useEffect, type RefObject } from "react";
import { hidesFocus, uncoverFocus } from "./focusCover";
import { measure } from "./useStickyHeight";

/**
 * A turned phone or a resized window can leave the focused field under the strip.
 * One that the reader scrolled there stays where it is.
 */
export function useKeepsFocusClear(strip: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const own = strip.current!;
    let hidden = false;
    const note = () => {
      hidden = hidesFocus(own);
    };
    const settle = () => {
      // First, so that `scroll-padding-top` knows the new height.
      measure(own);
      if (!hidden) uncoverFocus(own);
      note();
    };
    note();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(settle);
    observer?.observe(own);
    // A resize can move the field and leave the height of the strip alone.
    window.addEventListener("resize", settle);
    window.addEventListener("scroll", note, { passive: true });
    document.addEventListener("focusin", note);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", settle);
      window.removeEventListener("scroll", note);
      document.removeEventListener("focusin", note);
    };
  }, [strip]);
}
