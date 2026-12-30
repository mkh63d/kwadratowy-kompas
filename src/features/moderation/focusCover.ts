function coveredFocus(strip: HTMLElement) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || strip.contains(focused)) return;
  const cover = strip.getBoundingClientRect();
  const box = focused.getBoundingClientRect();
  if (box.top < cover.bottom && box.bottom > cover.top) return focused;
}

export const hidesFocus = (strip: HTMLElement) =>
  coveredFocus(strip) !== undefined;

export const uncoverFocus = (strip: HTMLElement) =>
  coveredFocus(strip)?.scrollIntoView({ block: "nearest" });

/**
 * Call before the form changes by itself; run the result once it has. The focused element
 * keeps its place in the window, and focus that lost its button goes to the field's note.
 */
export function holdFocus(form: HTMLElement) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !form.contains(focused)) return;
  const unit = focused.closest("[data-unit]");
  const control = unit?.querySelector<HTMLElement>("input, select, textarea");
  // The button under a note can go away with the change, so its field marks the place.
  const anchor = (focused.tagName === "BUTTON" && control) || focused;
  const strip = form.querySelector<HTMLElement>("[data-strip]");
  const { top } = anchor.getBoundingClientRect();
  const box = focused.getBoundingClientRect();
  // One the person scrolled away from is left there.
  const seen =
    box.bottom > 0 && box.top < innerHeight && !(strip && hidesFocus(strip));

  return () => {
    const shift = anchor.getBoundingClientRect().top - top;
    // A removed element has no place to keep.
    if (seen && shift && anchor.isConnected)
      window.scrollBy({ top: shift, behavior: "instant" });
    if (!focused.isConnected) {
      const note = unit?.querySelector<HTMLElement>("[data-note]");
      (note ?? control)?.focus({ preventScroll: true });
    }
    if (seen && strip) uncoverFocus(strip);
  };
}
