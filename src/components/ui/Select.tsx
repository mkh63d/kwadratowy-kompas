import type { ComponentProps } from "react";
import { CONTROL_CLASS, useFieldControl } from "./fieldControl";

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  const control = useFieldControl(props);
  return (
    <select className={`${CONTROL_CLASS} bg-white ${className}`} {...control} />
  );
}
