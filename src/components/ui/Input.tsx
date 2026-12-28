import type { ComponentProps } from "react";
import { CONTROL_CLASS, useFieldControl } from "./fieldControl";

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  const control = useFieldControl(props);
  return <input className={`${CONTROL_CLASS} ${className}`} {...control} />;
}
