import { useEffect, useRef } from "react";
import { NavigationType, useLocation, useNavigationType } from "react-router";

const APP_NAME = "Kwadratowy Kompas";

// Outlives the component: a heading that remounts on the same page must not take focus again.
let openedKey: string | undefined;

export function PageHeading({ title }: { title: string }) {
  const { pathname, key } = useLocation();
  const navigationType = useNavigationType();
  const heading = useRef<HTMLHeadingElement>(null);
  const openedPath = useRef<string>(undefined);

  useEffect(() => {
    document.title = title === APP_NAME ? title : `${title} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [title]);

  useEffect(() => {
    const previousKey = openedKey;
    openedKey = key;
    // A new query string on the same page (a filter, a search) is not a new page.
    const samePage = openedPath.current === pathname;
    openedPath.current = pathname;
    const firstLoad =
      previousKey === undefined && navigationType === NavigationType.Pop;
    if (samePage || previousKey === key || firstLoad) return;
    heading.current?.focus();
  }, [pathname, key, navigationType]);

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
