import { useEffect, useEffectEvent, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

const PAUSE_MS = 300;

export type SearchState = {
  /** Set on the history entry that starting a search added. */
  startedSearch?: boolean;
  /** Set by the type filter, which must not discard text not yet searched. */
  keepText?: boolean;
} | null;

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
    query,
    key: location.key,
    leaving: false,
  });

  // The address also changes under the field, by Back, Forward or a link.
  if (field.key !== location.key) {
    const filtered =
      (location.state as SearchState)?.keepText && query === field.query;
    // After our own step back, what was typed since must survive.
    const keep =
      filtered ||
      query === field.text.trim() ||
      (field.leaving && query === "");
    setField({
      text: keep ? field.text : query,
      query,
      key: location.key,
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
