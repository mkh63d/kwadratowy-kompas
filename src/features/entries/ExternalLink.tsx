import type { ReactNode } from "react";

export function ExternalLink({
  url,
  describedBy,
  children,
}: {
  url: URL;
  describedBy?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={url.href}
      rel="noopener noreferrer nofollow"
      aria-describedby={describedBy}
      className="rounded text-indigo-600 underline focus-visible:outline-2 focus-visible:outline-indigo-600"
    >
      {children}
      <span aria-hidden="true"> ↗</span>
      {!describedBy && <span className="sr-only"> (strona zewnętrzna)</span>}
    </a>
  );
}
