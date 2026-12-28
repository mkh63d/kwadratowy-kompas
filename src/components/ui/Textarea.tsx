import type { ComponentProps } from "react";
import { CONTROL_CLASS, useFieldControl } from "./fieldControl";

export function Textarea({
  className = "",
  rows = 4,
  ...props
}: ComponentProps<"textarea">) {
  const control = useFieldControl(props);
  return (
    <textarea
      rows={rows}
      className={`${CONTROL_CLASS} ${className}`}
      {...control}
    />
  );
}
