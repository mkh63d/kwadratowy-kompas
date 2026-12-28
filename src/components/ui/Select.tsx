import type { SelectHTMLAttributes } from "react";
import { CONTROL_CLASS, useFieldControl } from "./fieldControl";

export function Select({
  className = "",
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const control = useFieldControl(props);
  return (
    <select className={`${CONTROL_CLASS} bg-white ${className}`} {...control} />
  );
}
