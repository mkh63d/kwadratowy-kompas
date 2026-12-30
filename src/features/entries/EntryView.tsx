import { useQuery } from "convex/react";
import { useLayoutEffect } from "react";
import { api } from "../../../convex/_generated/api";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { useNow } from "./useNow";

export type EntryData = {
  /** `undefined` while loading, `null` for no such entry. */
  entry: PublicEntry | null | undefined;
  now: number;
};

// Draws nothing: the page keeps its heading outside the error boundary around this.
export function EntryView({
  slug,
  onData,
}: {
  slug: string;
  onData: (data: EntryData | undefined) => void;
}) {
  const entry = useQuery(api.entries.queries.getBySlug, {
    slug,
    includeSiteOnly: true,
  });
  const now = useNow();

  useLayoutEffect(() => {
    onData({ entry, now });
    return () => onData(undefined);
  }, [entry, now, onData]);

  return null;
}
