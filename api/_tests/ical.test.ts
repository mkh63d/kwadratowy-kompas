import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicEntry } from "../../convex/lib/publicEntry.js";
import { getConvexClient } from "../_lib/convex.js";
import { GET } from "../ical.js";

vi.mock("../_lib/convex.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../_lib/convex.js")>();
  return { ...actual, getConvexClient: vi.fn(actual.getConvexClient) };
});

const SITE = "https://kompas.example";
const query = vi.fn();

// Warsaw wall clock with its offset, so each case says which side of a clock change it is on.
const at = (iso: string) => Date.parse(iso);

function entry(slug: string, over: Partial<PublicEntry> = {}): PublicEntry {
  return {
    slug,
    type: "event",
    title: `Title ${slug}`,
    summary: `Summary ${slug}`,
    tags: [],
    startsAt: at("2027-01-15T18:00+01:00"),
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

const unescapeText = (value: string) =>
  value.replace(/\\([\\;,nN])/g, (_, char: string) =>
    char.toLowerCase() === "n" ? "\n" : char,
  );

type Properties = Record<string, string>;

// RFC 5545: CRLF lines of at most 75 octets, a leading space continues the line above.
function parseCalendar(body: string) {
  expect(body.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  for (const line of body.split("\r\n")) {
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(line).not.toMatch(/\p{Surrogate}/u);
  }
  const calendar: Properties = {};
  const events: Properties[] = [];
  let current = calendar;
  const lines = body.replaceAll("\r\n ", "").split("\r\n");
  expect(lines[0]).toBe("BEGIN:VCALENDAR");
  expect(lines.at(-1)).toBe("END:VCALENDAR");
  for (const line of lines.slice(1, -1)) {
    const colon = line.indexOf(":");
    const name = line.slice(0, colon);
    const value = line.slice(colon + 1);
    if (line === "BEGIN:VEVENT") events.push((current = {}));
    else if (line === "END:VEVENT") current = calendar;
    else {
      // In a text value a separator or a control character must not appear bare.
      if (/^(SUMMARY|DESCRIPTION|LOCATION)$/.test(name)) {
        expect(value.replace(/\\[\\;,n]/g, "")).not.toMatch(
          /[\\;,]|(?!\t)\p{Cc}/u,
        );
      }
      current[name] = value;
    }
  }
  return { calendar, events };
}

async function fetchCalendar() {
  const response = await GET();
  const body = await response.text();
  return { response, body, ...parseCalendar(body) };
}

beforeEach(() => {
  vi.stubEnv("SITE_URL", SITE);
  vi.mocked(getConvexClient).mockReturnValue({ query } as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  query.mockReset();
});

describe("/api/ical", () => {
  it("asks without news and never for site-only entries", async () => {
    answer([], entries(1));
    await fetchCalendar();
    expect(
      getFunctionName(query.mock.calls[0]?.[0] as FunctionReference<"query">),
    ).toBe("entries/queries:list");
    expect(query.mock.calls.map(([, args]) => args as unknown)).toStrictEqual(
      [null, "c1"].map((cursor) => ({
        excludeNews: true,
        paginationOpts: { numItems: 50, cursor },
      })),
    );
  });

  it("has cache and charset headers", async () => {
    answer(entries(1));
    const { response, calendar } = await fetchCalendar();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=900");
    expect(calendar).toMatchObject({
      VERSION: "2.0",
      "X-WR-CALNAME": "Kwadratowy Kompas",
    });
  });

  it("describes an event with a stable UID and its absolute link", async () => {
    answer([entry("meetup", { location: "Łódź, ul. Przykładowa 1; sala 2" })]);
    const { events } = await fetchCalendar();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      UID: "meetup@kwadratowy-kompas",
      DTSTAMP: "20270110T120000Z",
      DTSTART: "20270115T170000Z",
      SUMMARY: "Title meetup",
      "URL;VALUE=URI": `${SITE}/w/meetup`,
    });
    expect(unescapeText(events[0]?.DESCRIPTION ?? "")).toBe(
      `Summary meetup\n\n${SITE}/w/meetup`,
    );
    expect(unescapeText(events[0]?.LOCATION ?? "")).toBe(
      "Łódź, ul. Przykładowa 1; sala 2",
    );
  });

  it("is byte for byte the same when fetched later", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 0, 11));
    answer(entries(2));
    const first = (await fetchCalendar()).body;
    vi.setSystemTime(Date.UTC(2027, 0, 12));
    answer(entries(2));
    expect((await fetchCalendar()).body).toBe(first);
  });

  it("labels a sponsored event", async () => {
    answer([entry("paid", { sponsored: true })]);
    const { events } = await fetchCalendar();
    expect(events[0]?.SUMMARY).toBe("[Sponsorowane] Title paid");
  });

  it("keeps only events with a start", async () => {
    answer([
      entry("a", { type: "event" }),
      entry("b", { type: "szkolenie" }),
      entry("c", { type: "hackathon" }),
      entry("d", { type: "konkurs" }),
      entry("e", { type: "dofinansowanie" }),
      entry("f", { type: "ogloszenie" }),
      entry("g", { type: "news" }),
      entry("h", { startsAt: undefined, deadline: at("2027-02-01T12:00Z") }),
    ]);
    const { events } = await fetchCalendar();
    expect(events.map((event) => event.UID?.split("@")[0])).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it.each([
    ["UTC", 0],
    ["America/New_York", 300],
    ["Pacific/Auckland", -780],
  ])("uses Warsaw days with the process in %s", async (zone, offset) => {
    vi.stubEnv("TZ", zone);
    expect(new Date(2027, 0, 1).getTimezoneOffset()).toBe(offset);
    const allDay = (slug: string, start: string, end?: string) =>
      entry(slug, { startsAt: at(start), endsAt: end ? at(end) : undefined });
    answer([
      allDay("one", "2027-03-15T00:00+01:00"),
      allDay("same", "2027-03-15T00:00+01:00", "2027-03-15T23:59+01:00"),
      allDay("two", "2027-03-15T00:00+01:00", "2027-03-16T23:59+01:00"),
      allDay("spring", "2027-03-27T00:00+01:00", "2027-03-29T23:59+02:00"),
      allDay("spring-day", "2027-03-28T00:00+01:00"),
      allDay("autumn", "2027-10-30T00:00+02:00", "2027-11-01T23:59+01:00"),
      allDay("autumn-day", "2027-10-31T00:00+02:00"),
      allDay("year", "2027-12-31T00:00+01:00"),
    ]);
    const { events } = await fetchCalendar();
    expect(
      events.map((event) => [
        event["DTSTART;VALUE=DATE"],
        event["DTEND;VALUE=DATE"],
      ]),
    ).toEqual([
      ["20270315", "20270316"],
      ["20270315", "20270316"],
      ["20270315", "20270317"],
      ["20270327", "20270330"],
      ["20270328", "20270329"],
      ["20271030", "20271102"],
      ["20271031", "20271101"],
      ["20271231", "20280101"],
    ]);
  });

  it.each([
    [
      "no end: 6 hours",
      "2027-01-15T18:00+01:00",
      undefined,
      "20270115T170000Z",
      "20270115T230000Z",
    ],
    [
      "over the spring clock change",
      "2027-03-27T22:00+01:00",
      "2027-03-28T10:00+02:00",
      "20270327T210000Z",
      "20270328T080000Z",
    ],
    [
      "no end over the spring clock change",
      "2027-03-28T01:00+01:00",
      undefined,
      "20270328T000000Z",
      "20270328T060000Z",
    ],
    [
      "over the autumn clock change",
      "2027-10-31T02:30+02:00",
      "2027-10-31T02:30+01:00",
      "20271031T003000Z",
      "20271031T013000Z",
    ],
    [
      "over midnight",
      "2027-01-15T22:00+01:00",
      "2027-01-16T02:00+01:00",
      "20270115T210000Z",
      "20270116T010000Z",
    ],
    [
      "start without a time, end with one",
      "2027-01-15T00:00+01:00",
      "2027-01-15T14:00+01:00",
      "20270114T230000Z",
      "20270115T130000Z",
    ],
    [
      "start with a time, end without one",
      "2027-07-15T10:00+02:00",
      "2027-07-16T23:59+02:00",
      "20270715T080000Z",
      "20270716T215900Z",
    ],
    [
      "midnight in winter is not midnight in summer",
      "2027-07-15T01:00+02:00",
      undefined,
      "20270714T230000Z",
      "20270715T050000Z",
    ],
    [
      "an end equal to the start is left out",
      "2027-01-15T18:00+01:00",
      "2027-01-15T18:00+01:00",
      "20270115T170000Z",
      undefined,
    ],
  ])("times an event, %s", async (_, start, end, dtstart, dtend) => {
    answer([
      entry("x", { startsAt: at(start), endsAt: end ? at(end) : undefined }),
    ]);
    const { events } = await fetchCalendar();
    expect(events[0]?.DTSTART).toBe(dtstart);
    expect(events[0]?.DTEND).toBe(dtend);
  });

  it("escapes and folds long text so that it reads back unchanged", async () => {
    const text = `Żółć, gęślą; jaźń \\ "x" <y> & ]]> 🚀 ${"ą🚀,".repeat(60)}`;
    answer([
      entry("odd", {
        title: `${text}\r\nsecond\rthird\nfourth`,
        summary: text,
        location: text,
      }),
    ]);
    const { events } = await fetchCalendar();
    expect(unescapeText(events[0]?.SUMMARY ?? "")).toBe(
      `${text}\nsecond\nthird\nfourth`,
    );
    expect(unescapeText(events[0]?.DESCRIPTION ?? "")).toBe(
      `${text}\n\n${SITE}/w/odd`,
    );
    expect(unescapeText(events[0]?.LOCATION ?? "")).toBe(text);
  });

  it("drops control characters", async () => {
    const forbidden = "a\u0000b\u0008c\u000Bd\u001Fe\u007Ff\uD800g";
    answer([
      entry("odd", {
        title: forbidden,
        summary: forbidden,
        location: forbidden,
      }),
      entry("empty", { location: "\u0001" }),
    ]);
    const { events } = await fetchCalendar();
    expect(events[0]).toMatchObject({
      SUMMARY: "abcdefg",
      LOCATION: "abcdefg",
    });
    expect(events[0]?.DESCRIPTION).toMatch(/^abcdefg\\n/);
    expect(events[1]).not.toHaveProperty("LOCATION");
  });

  it("reads on over short, empty and eventless pages", async () => {
    answer(entries(1), [], [entry("call", { type: "konkurs" })], entries(1, 2));
    const { events } = await fetchCalendar();
    expect(events).toHaveLength(2);
    expect(query).toHaveBeenCalledTimes(4);
  });

  it("stops at 200 events", async () => {
    let next = 1;
    query.mockImplementation(() => {
      const page = entries(45, next);
      next += 45;
      return Promise.resolve({ page, isDone: false, continueCursor: "c" });
    });
    const { events } = await fetchCalendar();
    expect(events).toHaveLength(200);
    expect(query).toHaveBeenCalledTimes(5);
  });

  it("stops after 10 pages when there is always more", async () => {
    query.mockResolvedValue({ page: [], isDone: false, continueCursor: "c" });
    const { response, events } = await fetchCalendar();
    expect(response.status).toBe(200);
    expect(events).toEqual([]);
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

  it("answers the same 503 when Convex cannot be reached", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    query.mockRejectedValue(new Error("connect ECONNREFUSED internal"));
    await expectUnavailable(await GET());
    expect(log).toHaveBeenCalled();
  });
});

async function expectUnavailable(response: Response) {
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  await expect(response.text()).resolves.toBe('{"error":"unavailable"}');
}
