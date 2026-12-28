import { useEffect, useRef } from "react";
import { NavigationType, useLocation, useNavigationType } from "react-router";

const APP_NAME = "Kwadratowy Kompas";

// Both outlive the component, so that a heading which remounts on the same page does
// not take focus again. `undefined`: nothing opened yet; `null`: a page without a heading.
let openedPath: string | null | undefined;
let mountedHeadings = 0;

export function PageHeading({ title }: { title: string }) {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = title === APP_NAME ? title : `${title} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [title]);

  useEffect(() => {
    mountedHeadings += 1;
    return () => {
      mountedHeadings -= 1;
      // Deferred: the next page's heading mounts in the same commit.
      queueMicrotask(() => {
        if (mountedHeadings === 0) openedPath = null;
      });
    };
  }, []);

  useEffect(() => {
    // Comparing paths: a new query string (a filter, a search) is not a new page.
    const previousPath = openedPath;
    openedPath = pathname;
    const firstLoad =
      previousPath === undefined && navigationType === NavigationType.Pop;
    if (previousPath === pathname || firstLoad) return;
    heading.current?.focus();
  }, [pathname, navigationType]);

  return (
    <h1
      ref={heading}
      tabIndex={-1}
      className="rounded text-2xl font-bold tracking-tight wrap-break-word focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
    >
      {title}
    </h1>
  );
}
