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
