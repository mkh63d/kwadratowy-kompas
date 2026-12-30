// In forced colours the paper pill is not painted. The outline steps aside for the
// focus outline; the underline stays.
export const MENU_LINK_CLASS = [
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-3xl px-2.5 text-base font-bold text-muted md:px-4",
  "not-aria-[current=page]:hover:text-fg",
  "aria-[current=page]:bg-paper aria-[current=page]:text-ink",
  "forced-colors:aria-[current=page]:underline",
  "forced-colors:aria-[current=page]:not-focus-visible:outline-2 forced-colors:aria-[current=page]:not-focus-visible:outline-[Highlight]",
].join(" ");
