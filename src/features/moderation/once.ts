import type { MouseEvent } from "react";

/** The second click of a double click must not press what appeared under it. */
export const once = (act: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) act();
};
