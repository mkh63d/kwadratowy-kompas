import { createContext, useContext, type AriaAttributes } from "react";

type Field = { id: string; describedBy?: string; invalid: boolean };

export const FieldContext = createContext<Field | null>(null);

export const CONTROL_CLASS =
  "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-600 disabled:bg-slate-100 aria-invalid:border-red-700";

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
