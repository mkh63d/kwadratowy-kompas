import { readFileSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as feed from "../feed.js";
import * as ical from "../ical.js";
import * as mcp from "../mcp.js";
import * as og from "../og.js";
import * as sitemap from "../sitemap.js";
import { getConvexClient, siteUrl } from "./convex.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getConvexClient", () => {
  it.each([undefined, ""])("throws a config error for %j", (value) => {
    vi.stubEnv("CONVEX_URL", value);
    expect(() => getConvexClient()).toThrow(
      "Missing configuration: set CONVEX_URL",
    );
  });

  it("returns a client for CONVEX_URL", () => {
    vi.stubEnv("CONVEX_URL", "https://example.convex.cloud");
    const client = getConvexClient();
    expect(client).toBeInstanceOf(ConvexHttpClient);
    expect(client.url).toBe("https://example.convex.cloud");
  });
});

describe("siteUrl", () => {
  it("returns SITE_URL", () => {
    vi.stubEnv("SITE_URL", "https://kompas.example");
    expect(siteUrl()).toBe("https://kompas.example");
  });

  it("throws a config error without SITE_URL", () => {
    vi.stubEnv("SITE_URL", undefined);
    expect(() => siteUrl()).toThrow("Missing configuration: set SITE_URL");
  });
});

describe("api stubs", () => {
  it.each([
    ["GET /api/mcp", mcp.GET],
    ["POST /api/mcp", mcp.POST],
    ["GET /api/og", og.GET],
    ["GET /api/feed", feed.GET],
    ["GET /api/ical", ical.GET],
    ["GET /api/sitemap", sitemap.GET],
  ])("answers 501 to %s", async (_, handler) => {
    const response = handler();
    expect(response.status).toBe(501);
    await expect(response.json()).resolves.toEqual({
      error: "not_implemented",
    });
  });
});

interface Rewrite {
  source: string;
  destination: string;
  has?: { type: string; key: string; value: string }[];
}

const { rewrites } = JSON.parse(
  readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"),
) as { rewrites: Rewrite[] };

const PREVIEW_BOTS = [
  "facebookexternalhit",
  "LinkedInBot",
  "Twitterbot",
  "Slackbot",
  "Discordbot",
  "WhatsApp",
  "TelegramBot",
];
const PREVIEW_PATTERN = `.*(${PREVIEW_BOTS.join("|")}).*`;

describe("vercel.json rewrites", () => {
  it("lists the routes in order, the SPA catch-all last", () => {
    expect(rewrites).toStrictEqual([
      { source: "/feed.xml", destination: "/api/feed" },
      { source: "/events.ics", destination: "/api/ical" },
      { source: "/sitemap.xml", destination: "/api/sitemap" },
      {
        source: "/w/:slug",
        has: [{ type: "header", key: "user-agent", value: PREVIEW_PATTERN }],
        destination: "/api/og?slug=:slug",
      },
      { source: "/((?!api/).*)", destination: "/index.html" },
    ]);
  });

  // Vercel matches a `has` value against the whole header.
  const userAgent = new RegExp(`^${rewrites[3]?.has?.[0]?.value}$`);

  it.each([
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0)",
    "Twitterbot/1.0",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "WhatsApp/2.23.20.0 A",
    "TelegramBot (like TwitterBot)",
  ])("sends %s to the link preview", (value) => {
    expect(value).toMatch(userAgent);
  });

  it.each([
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36",
  ])("leaves %s on the SPA", (value) => {
    expect(value).not.toMatch(userAgent);
  });

  const catchAll = new RegExp(`^${rewrites[4]?.source}$`);

  it.each(["/", "/w/some-slug", "/apixel"])("serves the SPA on %s", (path) => {
    expect(path).toMatch(catchAll);
  });

  it.each(["/api/mcp", "/api/og", "/api/feed"])(
    "keeps %s out of the SPA",
    (path) => {
      expect(path).not.toMatch(catchAll);
    },
  );
});
