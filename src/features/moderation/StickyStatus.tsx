import { useLayoutEffect, useRef, type ReactNode } from "react";
import { uncoverFocus } from "./focusCover";
import { useStickyHeight } from "./useStickyHeight";

/**
 * The result of an action, kept in view below the header. `scroll-padding-top`
 * counts its height, so that the focus never lands under it.
 */
export function StickyStatus({ children }: { children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  const shown = useRef("");

  useStickyHeight(strip);

  // A new message can appear on top of the element that already has the focus.
  // No dependencies, for the same reason as in the measuring.
  useLayoutEffect(() => {
    const text = strip.current!.textContent;
    if (text && text !== shown.current) uncoverFocus(strip.current!);
    shown.current = text;
  });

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
