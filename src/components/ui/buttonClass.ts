const disabled = [
  "disabled:cursor-not-allowed disabled:border-dashed disabled:border-control disabled:bg-transparent disabled:text-muted",
  "aria-disabled:cursor-not-allowed aria-disabled:border-dashed aria-disabled:border-control aria-disabled:bg-transparent aria-disabled:text-muted",
  "forced-colors:disabled:border-[GrayText] forced-colors:disabled:text-[GrayText]",
  "forced-colors:aria-disabled:border-[GrayText] forced-colors:aria-disabled:text-[GrayText]",
].join(" ");

// `rounded-3xl` is a full pill at one line; `rounded-full` would cut a wrapped label.
// The transparent border keeps the pill visible in forced colours.
const VARIANTS = {
  primary:
    "border-transparent bg-accent text-ink not-disabled:not-aria-disabled:hover:brightness-90",
  secondary:
    "border-transparent bg-raised text-fg not-disabled:not-aria-disabled:hover:brightness-125",
  danger: "border-fg text-fg not-disabled:not-aria-disabled:hover:bg-raised",
};

export type ButtonVariant = keyof typeof VARIANTS;

export function buttonClass(variant: ButtonVariant = "primary") {
  return `px-card inline-flex min-h-12 items-center justify-center rounded-3xl border-2 py-2 text-center font-bold wrap-break-word ${VARIANTS[variant]} ${disabled}`;
}
