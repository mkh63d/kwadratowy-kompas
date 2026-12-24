import { describe, expect, it } from "vitest";
import { IngestRequest } from "./contract";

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
  ])("rejects %s", (_, value) => {
    expect(accepts(value)).toBe(false);
  });
});
