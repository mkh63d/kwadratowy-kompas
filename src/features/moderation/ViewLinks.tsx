import { Link } from "react-router";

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
    <nav aria-label={label} className="flex flex-wrap gap-4 text-sm">
      {(Object.keys(views) as View[]).map((view) => (
        <Link
          key={view}
          to={`?${param}=${view}`}
          aria-current={view === current ? "page" : undefined}
          className="rounded font-medium text-indigo-600 focus-visible:outline-2 focus-visible:outline-indigo-600 aria-[current=page]:text-slate-900 aria-[current=page]:underline"
        >
          {views[view]}
        </Link>
      ))}
    </nav>
  );
}
