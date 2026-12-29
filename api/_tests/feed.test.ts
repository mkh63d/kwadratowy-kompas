import { createRequire } from "node:module";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicEntry } from "../../convex/lib/publicEntry.js";
import { getConvexClient } from "../_lib/convex.js";
import { GET } from "../feed.js";

vi.mock("../_lib/convex.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../_lib/convex.js")>();
  return { ...actual, getConvexClient: vi.fn(actual.getConvexClient) };
});

const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (
    markup: string,
    options?: { contentType: string },
  ) => {
    window: { document: Node };
  };
};

interface Node {
  textContent: string | null;
  getAttribute(name: string): string | null;
  querySelector(selector: string): Node | null;
  querySelectorAll(selector: string): Iterable<Node>;
}

const SITE = "https://kompas.example";
const query = vi.fn();

function entry(slug: string, over: Partial<PublicEntry> = {}): PublicEntry {
  return {
    slug,
    type: "konkurs",
    title: `Title ${slug}`,
    summary: `Summary ${slug}`,
    tags: [],
    publishedAt: Date.UTC(2027, 0, 10, 12, 0),
    archived: false,
    featured: false,
    sponsored: false,
    attributions: [],
    promos: [],
    siteOnly: false,
    ...over,
  };
}

const entries = (count: number, from = 1) =>
  Array.from({ length: count }, (_, index) => entry(`e${from + index}`));

function answer(...pages: PublicEntry[][]) {
  pages.forEach((page, index) => {
    query.mockResolvedValueOnce({
      page,
      isDone: index === pages.length - 1,
      continueCursor: `c${index + 1}`,
    });
  });
}

const sentArgs = () => query.mock.calls.map(([, args]) => args as unknown);

async function fetchFeed() {
  const response = await GET();
  const xml = await response.text();
  // Throws on XML that is not well formed.
  const { document } = new JSDOM(xml, { contentType: "application/xml" })
    .window;
  const items = [...document.querySelectorAll("item")].map((item) => {
    const text = (name: string) => item.querySelector(name)?.textContent;
    return {
      title: text("title"),
      link: text("link"),
      guid: text("guid"),
      permalink: item.querySelector("guid")?.getAttribute("isPermaLink"),
      pubDate: text("pubDate"),
      description: text("description") ?? "",
    };
  });
  return { response, xml, document, items };
}

const paragraphs = (html: string) =>
  [...new JSDOM(html).window.document.querySelectorAll("p")].map(
    (p) => p.textContent,
  );

beforeEach(() => {
  vi.stubEnv("SITE_URL", SITE);
  vi.mocked(getConvexClient).mockReturnValue({ query } as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  query.mockReset();
});

describe("/api/feed", () => {
  it("asks for the latest of every type, never for site-only entries", async () => {
    answer([], entries(1));
    await fetchFeed();
    expect(
      getFunctionName(query.mock.calls[0]?.[0] as FunctionReference<"query">),
    ).toBe("entries/queries:list");
    expect(sentArgs()).toStrictEqual(
      [null, "c1"].map((cursor) => ({
        sort: "published",
        order: "desc",
        paginationOpts: { numItems: 50, cursor },
      })),
    );
  });

  it("is an RSS channel with cache and charset headers", async () => {
    answer(entries(1));
    const { response, document } = await fetchFeed();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "application/rss+xml; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=900");
    const channel = (name: string) =>
      document.querySelector(`channel > ${name}`)?.textContent;
    expect(channel("title")).toBe("Kwadratowy Kompas");
    expect(channel("link")).toBe(`${SITE}/`);
    expect(channel("language")).toBe("pl");
  });

  it("links each item absolutely, with that link as its guid and its date", async () => {
    answer([entry("grant")]);
    const { items } = await fetchFeed();
    expect(items).toEqual([
      {
        title: "Title grant",
        link: `${SITE}/w/grant`,
        guid: `${SITE}/w/grant`,
        permalink: "true",
        pubDate: "Sun, 10 Jan 2027 12:00:00 GMT",
        description: "<p>Summary grant</p>",
      },
    ]);
  });

  it("labels a sponsored entry and names the attribution as text", async () => {
    answer([
      entry("paid", {
        sponsored: true,
        attributions: [{ name: "Example <Org>", url: "https://example.org" }],
      }),
    ]);
    const { items, xml } = await fetchFeed();
    expect(items[0]?.title).toBe("[Sponsorowane] Title paid");
    expect(paragraphs(items[0]?.description ?? "")).toEqual([
      "Summary paid",
      "Źródło: Example <Org>",
    ]);
    expect(xml).not.toContain("https://example.org");
  });

  it("carries markup, entities, CDATA ends and emoji through unchanged", async () => {
    const text = `A & B <i>"c"</i> 'd' ]]> e ]]> &amp; &lt; zażółć 🚀; f, g`;
    answer([entry("odd", { title: text, summary: `${text}\r\nsecond` })]);
    const { items } = await fetchFeed();
    expect(items[0]?.title).toBe(text);
    expect(paragraphs(items[0]?.description ?? "")).toEqual([`${text}second`]);
    expect(items[0]?.description).toContain("<br/>second");
  });

  it("drops characters XML 1.0 does not allow", async () => {
    const forbidden = "a\u0000b\u0008c\u000Bd\u001Fe\uFFFEf\uD800g";
    answer([
      entry("odd", {
        title: forbidden,
        summary: forbidden,
        attributions: [{ name: forbidden }],
      }),
    ]);
    const { items } = await fetchFeed();
    expect(items[0]?.title).toBe("abcdefg");
    expect(paragraphs(items[0]?.description ?? "")).toEqual([
      "abcdefg",
      "Źródło: abcdefg",
    ]);
  });

  it("reads on over short and empty pages until the end", async () => {
    answer(entries(1), [], [], entries(2, 2));
    const { items } = await fetchFeed();
    expect(items.map((item) => item.title)).toEqual([
      "Title e1",
      "Title e2",
      "Title e3",
    ]);
    expect(query).toHaveBeenCalledTimes(4);
  });

  it("stops at 50 items", async () => {
    answer(entries(30), entries(30, 31), entries(30, 61));
    const { items } = await fetchFeed();
    expect(items).toHaveLength(50);
    expect(items.at(-1)?.title).toBe("Title e50");
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("stops after 10 pages when there is always more", async () => {
    query.mockResolvedValue({ page: [], isDone: false, continueCursor: "c" });
    const { response, items } = await fetchFeed();
    expect(response.status).toBe(200);
    expect(items).toEqual([]);
    expect(query).toHaveBeenCalledTimes(10);
  });

  it.each(["CONVEX_URL", "SITE_URL"])(
    "answers 503, uncached and without details, when %s is missing",
    async (name) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const actual =
        await vi.importActual<typeof import("../_lib/convex.js")>(
          "../_lib/convex.js",
        );
      vi.mocked(getConvexClient).mockImplementation(actual.getConvexClient);
      vi.stubEnv("CONVEX_URL", "https://example.convex.cloud");
      vi.stubEnv(name, "");
      await expectUnavailable(await GET());
      expect(log).toHaveBeenCalled();
    },
  );

  it("answers the same 503 when a later page cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    query
      .mockResolvedValueOnce({
        page: entries(1),
        isDone: false,
        continueCursor: "c1",
      })
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED internal"));
    await expectUnavailable(await GET());
    expect(log).toHaveBeenCalled();
  });
});

async function expectUnavailable(response: Response) {
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  await expect(response.text()).resolves.toBe('{"error":"unavailable"}');
}
