import { useEffect, useRef } from "react";

/**
 * Focuses the `h2` inside the returned ref when `view` changes, but not for the
 * first one. `null` stands for a passing state and is ignored.
 */
export function useFocusOnChange<Element extends HTMLElement>(
  view: string | null,
) {
  const container = useRef<Element>(null);
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (view === null) return;
    if (previous.current !== null && previous.current !== view) {
      container.current?.querySelector("h2")?.focus();
    }
    previous.current = view;
  }, [view]);
  return container;
}
