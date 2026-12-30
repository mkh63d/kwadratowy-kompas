// How much of a cut pill shows and hides, so that it reads as cut: its text
// starts 12 px inside it.
const SHOWN = 24;
const HIDDEN = 16;

// A pill that ends at the edge of the row hides that more follow, so the gap
// grows until one is cut.
export function cutAPill(row: HTMLElement) {
  row.style.columnGap = "";
  if (row.scrollWidth <= row.clientWidth) return;
  const start = row.getBoundingClientRect().left - row.scrollLeft;
  const edge = row.clientWidth;
  const pills = [...row.children].map((pill) => {
    const { left, right } = pill.getBoundingClientRect();
    return { left: left - start, right: right - start };
  });
  const shown = pills.filter(({ left }) => left + SHOWN <= edge);
  const last = shown.at(-1);
  if (!last || shown.length < 2 || last.right - HIDDEN >= edge) return;
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const extra = (edge + HIDDEN - last.right) / (shown.length - 1);
  row.style.columnGap = `${gap + extra}px`;
}

// Not `scrollIntoView`: that may scroll the page as well.
export function revealInRow(row: HTMLElement, pill: Element) {
  // Leaves a part of the neighbouring pill in sight.
  const peek = SHOWN + (parseFloat(getComputedStyle(row).columnGap) || 0);
  const box = row.getBoundingClientRect();
  const target = pill.getBoundingClientRect();
  const before = target.left - box.left - peek;
  const after = target.right - box.right + peek;
  if (before < 0) row.scrollLeft += before;
  else if (after > 0) row.scrollLeft += Math.min(after, before);
}

// A pill focused from the keyboard wins over the current one.
export function arrangeRow(
  row: HTMLElement,
  from: number,
  showCurrent: boolean,
) {
  cutAPill(row);
  row.scrollLeft = from;
  const pill =
    row.querySelector(":focus-visible") ??
    (showCurrent ? row.querySelector('[aria-current="page"]') : null);
  if (pill) revealInRow(row, pill);
}
