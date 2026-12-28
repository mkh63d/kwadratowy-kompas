import { useId, type ReactNode } from "react";
import { FieldContext } from "./fieldControl";

/** Wraps one `Input`, `Textarea` or `Select` and supplies its `id` and ARIA wiring. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ");

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <FieldContext
        value={{
          id,
          describedBy: describedBy || undefined,
          invalid: Boolean(error),
        }}
      >
        {children}
      </FieldContext>
      {hint ? (
        <p id={hintId} className="text-sm text-slate-600">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
