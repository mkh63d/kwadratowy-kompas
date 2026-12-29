import type { PublicEntry } from "../../../convex/lib/publicEntry";

export function entry(fields: Partial<PublicEntry>): PublicEntry {
  return {
    slug: "example",
    type: "konkurs",
    title: "Example title",
    summary: "Example summary",
    tags: [],
    publishedAt: 0,
    archived: false,
    featured: false,
    sponsored: false,
    attributions: [],
    promos: [],
    siteOnly: false,
    ...fields,
  };
}
