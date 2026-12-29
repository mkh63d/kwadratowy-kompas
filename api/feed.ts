import type { FunctionReturnType } from "convex/server";
import { Feed } from "feed";
import { api } from "../convex/_generated/api.js";
import { getConvexClient, siteUrl } from "./_lib/convex.js";

type ListResult = FunctionReturnType<typeof api.entries.queries.list>;
type Entry = ListResult["page"][number];

const MAX_ITEMS = 50;
const MAX_PAGES = 10;

// The server filters after paginating, so a page can be short or empty before the end.
async function latestEntries(): Promise<Entry[]> {
  const client = getConvexClient();
  const entries: Entry[] = [];
  let cursor: string | null = null;
  for (
    let page = 0;
    page < MAX_PAGES && entries.length < MAX_ITEMS;
    page += 1
  ) {
    const result: ListResult = await client.query(api.entries.queries.list, {
      sort: "published",
      order: "desc",
      paginationOpts: { numItems: MAX_ITEMS, cursor },
    });
    entries.push(...result.page);
    if (result.isDone) break;
    cursor = result.continueCursor;
  }
  return entries.slice(0, MAX_ITEMS);
}

// XML 1.0 has no way to carry these, not even as character references.
function clean(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/(?![\t\n])[\p{Cc}\p{Surrogate}\uFFFE\uFFFF]/gu, "");
}

// Readers render a description as HTML.
function paragraph(text: string): string {
  const html = clean(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "<br/>");
  return `<p>${html}</p>`;
}

function toRss(entries: Entry[], site: string): string {
  const [newest] = entries;
  const feed = new Feed({
    title: "Kwadratowy Kompas",
    description: "Okazje i aktualności z Łodzi.",
    id: `${site}/`,
    link: `${site}/`,
    language: "pl",
    feedLinks: { rss: `${site}/feed.xml` },
    updated: newest && new Date(newest.publishedAt),
    generator: false,
  });

  for (const entry of entries) {
    const title = clean(
      entry.sponsored ? `[Sponsorowane] ${entry.title}` : entry.title,
    );
    feed.addItem({
      // The library's own CDATA title breaks on a second "]]>", so it is written
      // as escaped text; it undoes one level of "&amp;" first.
      title: "",
      extensions: [
        {
          name: "title",
          objects: { _text: title.replaceAll("&", "&amp;") },
        },
      ],
      link: `${site}/w/${entry.slug}`,
      date: new Date(entry.publishedAt),
      description: [
        entry.summary,
        ...entry.attributions.map(({ name }) => `Źródło: ${name}`),
      ]
        .map(paragraph)
        .join(""),
    });
  }
  return feed.rss2();
}

export async function GET(): Promise<Response> {
  try {
    const site = siteUrl();
    return new Response(toRss(await latestEntries(), site), {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=900",
      },
    });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
