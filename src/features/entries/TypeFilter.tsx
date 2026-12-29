import type { Ref } from "react";
import { Link, useSearchParams } from "react-router";
import { OPPORTUNITY_TYPES, TYPE_LABELS, type OpportunityType } from "./labels";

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
  // The other parameters, such as the search text, stay.
  const searchFor = (type: OpportunityType | undefined) => {
    const next = new URLSearchParams(params);
    if (type) next.set("typ", type);
    else next.delete("typ");
    return next.toString();
  };

  return (
    <nav aria-label="Typ okazji" className="flex flex-wrap gap-2">
      <Link
        ref={allRef}
        to={{ search: searchFor(undefined) }}
        aria-current={selected === undefined ? "page" : undefined}
        className={LINK_CLASS}
      >
        Wszystkie
      </Link>
      {OPPORTUNITY_TYPES.map((type) => (
        <Link
          key={type}
          to={{ search: searchFor(type) }}
          aria-current={selected === type ? "page" : undefined}
          className={LINK_CLASS}
        >
          {TYPE_LABELS[type]}
        </Link>
      ))}
    </nav>
  );
}
