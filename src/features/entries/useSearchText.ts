import { useEffect, useEffectEvent, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

const PAUSE_MS = 300;

/** Marks the history entry that starting a search added. */
type SearchState = { startedSearch?: boolean } | null;

/**
 * The text of the search field, kept in step with `?q=`. A search adds one history
 * entry when it starts and rewrites it while the reader types on.
 */
export function useSearchText() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const query = (params.get("q") ?? "").trim();
  const [field, setField] = useState({
    text: query,
    seen: query,
    leaving: false,
  });

  // The address also changes under the field, by Back, Forward or a link.
  if (field.seen !== query) {
    // After our own step back, what was typed since must survive.
    const keep = query === field.text.trim() || (field.leaving && query === "");
    setField({
      text: keep ? field.text : query,
      seen: query,
      leaving: false,
    });
  }

  const typed = field.text.trim();
  const setText = (text: string) =>
    setField((current) => ({ ...current, text }));

  const commit = useEffectEvent(() => {
    const state = location.state as SearchState;
    // Rewriting the entry would leave two equal ones, and Back would seem dead.
    if (typed === "" && state?.startedSearch) {
      setField((current) => ({ ...current, leaving: true }));
      void navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    if (typed === "") next.delete("q");
    else next.set("q", typed);
    void navigate(
      { search: next.toString() },
      {
        replace: query !== "",
        state: query === "" ? { startedSearch: true } : state,
        // A later render would put the old address back into the field.
        flushSync: true,
      },
    );
  });

  useEffect(() => {
    if (typed === query) return;
    const timer = setTimeout(commit, typed === "" ? 0 : PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, query]);

  return { text: field.text, setText, typed, query };
}
