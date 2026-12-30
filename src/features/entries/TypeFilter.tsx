import { useEffect, useLayoutEffect, useRef, type Ref } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { MENU_LINK_CLASS } from "../../app/menuLinkClass";
import { OPPORTUNITY_TYPES, TYPE_LABELS, type OpportunityType } from "./labels";
import { arrangeRow, revealInRow } from "./pillRow";
import type { SearchState } from "./useSearchText";

// The padding leaves room for the focus outline, which a scrolling box clips.
const ROW =
  "-mx-gutter px-gutter -my-1.5 flex gap-2 overflow-x-auto py-1.5 [scrollbar-width:none] narrow:flex-wrap narrow:overflow-visible md:flex-wrap md:overflow-visible";
const PILL = `${MENU_LINK_CLASS} shrink-0`;

export function TypeFilter({
  selected,
  allRef,
}: {
  selected: OpportunityType | undefined;
  allRef: Ref<HTMLAnchorElement>;
}) {
  const [params] = useSearchParams();
  const location = useLocation();
  const row = useRef<HTMLDivElement>(null);

  const width = useRef(0);
  // Where the row was last put, to tell whether the reader has scrolled it since.
  const placed = useRef(0);
  const moved = useRef(false);

  useLayoutEffect(() => {
    if (!row.current) return;
    moved.current = false;
    width.current = row.current.clientWidth;
    arrangeRow(row.current, row.current.scrollLeft, true);
    placed.current = row.current.scrollLeft;
  }, [selected]);

  useEffect(() => {
    const rearrange = () => {
      const element = row.current;
      if (!element) return;
      width.current = element.clientWidth;
      const end = element.scrollWidth - element.clientWidth;
      // A widened row pulls the position back to its new end by itself. Zoom
      // makes positions fractional, hence the pixel of slack.
      const expected = Math.min(placed.current, end);
      moved.current ||= Math.abs(element.scrollLeft - expected) > 1;
      // A wrapped row has no position of the reader's to keep.
      if (end <= 0) moved.current = false;
      // From the start, as on a fresh load, so that a pill is cut.
      arrangeRow(
        element,
        moved.current ? element.scrollLeft : 0,
        !moved.current,
      );
      placed.current = element.scrollLeft;
    };
    // Phone browsers also resize when their toolbar or keyboard moves.
    const onResize = () => {
      if (row.current?.clientWidth !== width.current) rearrange();
    };
    // The web font changes the width of the pills when it arrives.
    void document.fonts?.ready.then(rearrange);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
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
    // `flow-root` keeps the row's negative margins from collapsing outwards.
    <nav aria-label="Typ okazji" className="flow-root">
      <div
        ref={row}
        className={ROW}
        // Keyboard only: moving a pill under a pointer would lose the click.
        onFocus={({ currentTarget, target }) => {
          if (target.matches(":focus-visible")) {
            revealInRow(currentTarget, target);
          }
        }}
      >
        <Link
          ref={allRef}
          {...linkTo(undefined)}
          aria-current={selected === undefined ? "page" : undefined}
          className={PILL}
        >
          Wszystkie
        </Link>
        {OPPORTUNITY_TYPES.map((type) => (
          <Link
            key={type}
            {...linkTo(type)}
            aria-current={selected === type ? "page" : undefined}
            className={PILL}
          >
            {TYPE_LABELS[type]}
          </Link>
        ))}
      </div>
    </nav>
  );
}
