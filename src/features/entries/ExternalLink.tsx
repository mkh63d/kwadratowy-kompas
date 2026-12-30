import type { ReactNode } from "react";

export function ExternalLink({
  url,
  describedBy,
  className,
  children,
}: {
  url: URL;
  describedBy?: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <a
      href={url.href}
      rel="noopener noreferrer nofollow"
      aria-describedby={describedBy}
      className={className}
    >
      {/* One box, so that a flex link keeps the arrow with its text. */}
      <span>
        {children}
        <span aria-hidden="true">{"\u00a0↗"}</span>
      </span>
      {!describedBy && <span className="sr-only"> (strona zewnętrzna)</span>}
    </a>
  );
}
