import type { InputHTMLAttributes } from "react";
import { CONTROL_CLASS, useFieldControl } from "./fieldControl";

export function Input({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const control = useFieldControl(props);
  return <input className={`${CONTROL_CLASS} ${className}`} {...control} />;
}
