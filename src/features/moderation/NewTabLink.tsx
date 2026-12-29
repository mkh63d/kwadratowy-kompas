import type { ReactNode } from "react";
import { Link } from "react-router";
import { LINK_CLASS } from "./linkClass";

// A new tab, so that the typed text is not lost.
export function NewTabLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} target="_blank" rel="noreferrer" className={LINK_CLASS}>
      {children}
      <span className="sr-only"> (otwiera się w nowej karcie)</span>
    </Link>
  );
}
