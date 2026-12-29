import { Link } from "react-router";
import { MENU_LINK_CLASS } from "../../app/menuLinkClass";

export function ViewLinks<View extends string>({
  label,
  param,
  views,
  current,
}: {
  label: string;
  param: string;
  views: Record<View, string>;
  current: View;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {(Object.keys(views) as View[]).map((view) => (
        <Link
          key={view}
          to={`?${param}=${view}`}
          aria-current={view === current ? "page" : undefined}
          className={MENU_LINK_CLASS}
        >
          {views[view]}
        </Link>
      ))}
    </nav>
  );
}
