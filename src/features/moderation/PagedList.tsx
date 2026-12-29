import type { PaginationStatus } from "convex/browser";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Card } from "../../components/ui/Card";
import { SubmitButton } from "../account/SubmitButton";

export const PAGE_SIZE = 20;

const MORE = Symbol("more");

type Paged<Item> = {
  results: Item[];
  status: PaginationStatus;
  loadMore: (numItems: number) => void;
};

// A page can come back short or empty before the end, so one request may take several.
function useWholeBatches({ results, status, loadMore }: Paged<unknown>) {
  const [wanted, setWanted] = useState<number | null>(PAGE_SIZE);
  const count = results.length;
  if (wanted !== null && (count >= wanted || status === "Exhausted")) {
    setWanted(null);
  }
  useEffect(() => {
    if (status === "CanLoadMore" && (wanted !== null || count === 0)) {
      loadMore(PAGE_SIZE);
    }
  }, [status, wanted, count, loadMore]);
  return () => setWanted(count + PAGE_SIZE);
}

/**
 * Rows leave the list whenever someone handles them, also while a person is on
 * one, so the focus is moved to the row that takes its place. The page scrolls
 * to it only after the person's own action.
 */
export function PagedList<Item extends { _id: string }>({
  paged,
  empty,
  isOwn,
  children,
}: {
  paged: Paged<Item>;
  empty: ReactNode;
  isOwn?: (id: string) => boolean;
  children: (item: Item) => ReactNode;
}) {
  const { results, status } = paged;
  const loadNextBatch = useWholeBatches(paged);
  const container = useRef<HTMLDivElement>(null);
  const message = useRef<HTMLDivElement>(null);
  const askedForMore = useRef(false);
  const list = useRef<HTMLUListElement>(null);
  const focused = useRef<string | typeof MORE | null>(null);
  const previousIds = useRef<string[]>([]);
  const countBeforeMore = useRef(0);

  // A click on nothing focusable reports no new focus target.
  useEffect(() => {
    function release({ target }: PointerEvent) {
      const hit = (target as Element).closest("li, button");
      if (!hit || !container.current?.contains(hit)) focused.current = null;
    }
    document.addEventListener("pointerdown", release);
    return () => document.removeEventListener("pointerdown", release);
  }, []);

  useLayoutEffect(() => {
    const before = previousIds.current;
    previousIds.current = results.map((item) => item._id);
    const last = focused.current;
    if (last === null || document.activeElement !== document.body) return;
    let index: number;
    let own: boolean;
    if (last === MORE) {
      if (status !== "Exhausted") return;
      index = countBeforeMore.current;
      own = askedForMore.current;
    } else {
      if (previousIds.current.includes(last)) return;
      index = before.indexOf(last);
      own = isOwn?.(last) ?? false;
    }
    const rows = list.current?.children;
    const row = rows?.[Math.min(index, rows.length - 1)];
    const next = (row as HTMLElement | undefined) ?? message.current;
    next?.focus({ preventScroll: !own });
  });

  const loading = results.length === 0 && status !== "Exhausted";
  return (
    <div
      ref={container}
      className="space-y-4"
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) focused.current = null;
      }}
    >
      <div
        ref={message}
        role="status"
        tabIndex={-1}
        className="rounded focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        {loading && <p>Wczytuję…</p>}
        {results.length === 0 && status === "Exhausted" && empty}
      </div>
      {results.length > 0 && (
        <ul ref={list} className="space-y-4">
          {results.map((item) => (
            <li
              key={item._id}
              tabIndex={-1}
              onFocus={() => (focused.current = item._id)}
              className="rounded-lg focus-visible:outline-2 focus-visible:outline-indigo-600"
            >
              <Card className="space-y-2 wrap-anywhere">{children(item)}</Card>
            </li>
          ))}
        </ul>
      )}
      {status !== "LoadingFirstPage" && status !== "Exhausted" && (
        <SubmitButton
          type="button"
          variant="secondary"
          busy={status === "LoadingMore"}
          onFocus={() => {
            focused.current = MORE;
            countBeforeMore.current = results.length;
            askedForMore.current = false;
          }}
          onClick={() => {
            focused.current = MORE;
            askedForMore.current = true;
            countBeforeMore.current = results.length;
            loadNextBatch();
          }}
        >
          Pokaż więcej
        </SubmitButton>
      )}
    </div>
  );
}
