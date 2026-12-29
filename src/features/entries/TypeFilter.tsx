import type { Ref } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { OPPORTUNITY_TYPES, TYPE_LABELS, type OpportunityType } from "./labels";
import type { SearchState } from "./useSearchText";

const LINK_CLASS =
  "rounded-md px-2 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-indigo-600 aria-[current=page]:bg-slate-100 aria-[current=page]:underline";

export function TypeFilter({
  selected,
  allRef,
}: {
  selected: OpportunityType | undefined;
  allRef: Ref<HTMLAnchorElement>;
}) {
  const [params] = useSearchParams();
  const location = useLocation();
  const linkTo = (type: OpportunityType | undefined) => {
    // The other parameters, such as the search text, stay.
    const next = new URLSearchParams(params);
    if (type) next.set("typ", type);
    else next.delete("typ");
    const search = next.toString();
    // The router replaces the entry for a link to the current address, so its
    // state has to be carried over, or Back would seem dead after clearing.
    const current = (search && `?${search}`) === location.search;
    const state: SearchState = {
      ...(current ? (location.state as SearchState) : null),
      keepText: true,
    };
    return { to: { search }, state };
  };

  return (
    <nav aria-label="Typ okazji" className="flex flex-wrap gap-2">
      <Link
        ref={allRef}
        {...linkTo(undefined)}
        aria-current={selected === undefined ? "page" : undefined}
        className={LINK_CLASS}
      >
        Wszystkie
      </Link>
      {OPPORTUNITY_TYPES.map((type) => (
        <Link
          key={type}
          {...linkTo(type)}
          aria-current={selected === type ? "page" : undefined}
          className={LINK_CLASS}
        >
          {TYPE_LABELS[type]}
        </Link>
      ))}
    </nav>
  );
}
