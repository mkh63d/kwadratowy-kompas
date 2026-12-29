import type { ComponentProps } from "react";
import { buttonClass, type ButtonVariant } from "./buttonClass";

export function Button({
  className = "",
  type = "button",
  variant,
  ...props
}: ComponentProps<"button"> & {
  variant?: ButtonVariant;
}) {
  return (
    <button
      type={type}
      className={`${buttonClass(variant)} ${className}`}
      {...props}
    />
  );
}
