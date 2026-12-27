import { describe, expect, it } from "vitest";
import { IngestRequest, IngestRunRequest } from "./contract";

const item = {
  externalId: "msg-1",
  text: "Invented hackathon in Łódź",
  postedAt: 1_700_000_000_000,
  url: "https://example.com/post",
};
const request = { source: "startupywpolsce-wa", items: [item] };

function accepts(value: unknown) {
  return IngestRequest.safeParse(value).success;
}

function withItem(patch: object) {
  return { ...request, items: [{ ...item, ...patch }] };
}

function withItems(count: number) {
  return { ...request, items: Array.from({ length: count }, () => item) };
}

describe("IngestRequest", () => {
  it("accepts a full request and one without the optional fields", () => {
    expect(IngestRequest.parse(request)).toStrictEqual(request);
    expect(
      accepts({ ...request, items: [{ externalId: "a", text: "b" }] }),
    ).toBe(true);
  });

  it.each([
    ["1 item", withItems(1)],
    ["50 items", withItems(50)],
    ["an intact emoji", withItem({ text: "party 🎉" })],
    ["a 200-char externalId", withItem({ externalId: "a".repeat(200) })],
    ["a 20000-char text", withItem({ text: "a".repeat(20_000) })],
  ])("accepts %s", (_, value) => {
    expect(accepts(value)).toBe(true);
  });

  it.each([
    ["an extra root key", { ...request, extra: 1 }],
    ["an extra item key", withItem({ author: "x" })],
    ["no items", withItems(0)],
    ["51 items", withItems(51)],
    ["no source", { items: [item] }],
    ["an upper-case source", { ...request, source: "Startupy" }],
    ["an underscore in source", { ...request, source: "startupy_x" }],
    ["an empty externalId", withItem({ externalId: "" })],
    ["a 201-char externalId", withItem({ externalId: "a".repeat(201) })],
    ["an empty text", withItem({ text: "" })],
    ["a 20001-char text", withItem({ text: "a".repeat(20_001) })],
    ["a zero postedAt", withItem({ postedAt: 0 })],
    ["a fractional postedAt", withItem({ postedAt: 1.5 })],
    ["an http URL", withItem({ url: "http://example.com" })],
    ["an ftp URL", withItem({ url: "ftp://example.com" })],
    ["a non-URL", withItem({ url: "example" })],
    ["a lone high surrogate in text", withItem({ text: "a\ud800b" })],
    ["a lone low surrogate in externalId", withItem({ externalId: "\udc00" })],
    [
      "a lone surrogate in url",
      withItem({ url: "https://example.org/\ud800" }),
    ],
  ])("rejects %s", (_, value) => {
    expect(accepts(value)).toBe(false);
  });
});

describe("IngestRunRequest", () => {
  const start = { phase: "start", source: "example-scraper" };
  const finish = { phase: "finish", source: "example-scraper", foundCount: 5 };
  const runAccepts = (value: unknown) =>
    IngestRunRequest.safeParse(value).success;

  it.each([
    ["start", start],
    ["finish without error", finish],
    ["finish with error", { ...finish, error: "news:empty_list" }],
    ["foundCount 0", { ...finish, foundCount: 0 }],
    ["foundCount 10000", { ...finish, foundCount: 10_000 }],
    ["a 1-char error", { ...finish, error: "x" }],
    ["a 500-char error", { ...finish, error: "x".repeat(500) }],
    ["an emoji in error", { ...finish, error: "ok 🎉" }],
  ])("accepts %s", (_, value) => {
    expect(runAccepts(value)).toBe(true);
  });

  it.each([
    ["an extra key in start", { ...start, foundCount: 1 }],
    ["an extra key in finish", { ...finish, extra: 1 }],
    ["an unknown phase", { ...start, phase: "middle" }],
    ["no phase", { source: "example-scraper" }],
    ["a bad source key", { ...start, source: "Example_Scraper" }],
    ["a bad source key in finish", { ...finish, source: "a b" }],
    ["no foundCount", { phase: "finish", source: "example-scraper" }],
    ["foundCount -1", { ...finish, foundCount: -1 }],
    ["foundCount 10001", { ...finish, foundCount: 10_001 }],
    ["a fractional foundCount", { ...finish, foundCount: 1.5 }],
    ["an empty error", { ...finish, error: "" }],
    ["a 501-char error", { ...finish, error: "x".repeat(501) }],
    ["a lone surrogate in error", { ...finish, error: "x\ud800" }],
  ])("rejects %s", (_, value) => {
    expect(runAccepts(value)).toBe(false);
  });
});
