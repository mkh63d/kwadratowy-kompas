import type { TextareaHTMLAttributes } from "react";
import { CONTROL_CLASS, useFieldControl } from "./fieldControl";

export function Textarea({
  className = "",
  rows = 4,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const control = useFieldControl(props);
  return (
    <textarea
      rows={rows}
      className={`${CONTROL_CLASS} ${className}`}
      {...control}
    />
  );
}
