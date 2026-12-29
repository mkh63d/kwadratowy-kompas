import { createContext, useContext, type AriaAttributes } from "react";

type Field = { id: string; describedBy?: string; invalid: boolean };

export const FieldContext = createContext<Field | null>(null);

// Native picker icons follow `color-scheme`: dark like the field, the reader's own in forced colours.
export const CONTROL_CLASS =
  "min-h-12 w-full min-w-0 scheme-dark forced-colors:scheme-light-dark rounded-field border border-control bg-canvas px-[min(0.875rem,4vw)] py-2 text-base text-fg placeholder:text-muted disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted disabled:opacity-100 aria-invalid:border-fg aria-invalid:border-l-9";

export function useFieldControl<Props extends AriaAttributes & { id?: string }>(
  props: Props,
): Props {
  const field = useContext(FieldContext);
  if (!field) return props;
  const describedBy = [field.describedBy, props["aria-describedby"]]
    .filter(Boolean)
    .join(" ");
  return {
    ...props,
    id: field.id,
    "aria-describedby": describedBy || undefined,
    "aria-invalid": field.invalid || undefined,
  };
}
