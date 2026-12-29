import type { FunctionReturnType } from "convex/server";
import ical from "ical-generator";
import { api } from "../convex/_generated/api.js";
import type { EntryType } from "../convex/lib/enums.js";
import { getConvexClient, siteUrl } from "./_lib/convex.js";

type ListResult = FunctionReturnType<typeof api.entries.queries.list>;
type Entry = ListResult["page"][number];
type Event = Entry & { startsAt: number };

const MAX_EVENTS = 200;
const PAGE_SIZE = 50;
const MAX_PAGES = 10;
const DEFAULT_DURATION_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const IS_EVENT_TYPE: Record<EntryType, boolean> = {
  event: true,
  szkolenie: true,
  hackathon: true,
  dofinansowanie: false,
  konkurs: false,
  ogloszenie: false,
  news: false,
};

function isEvent(entry: Entry): entry is Event {
  return IS_EVENT_TYPE[entry.type] && entry.startsAt !== undefined;
}

// The server filters after paginating, so a page can be short or empty before the end.
async function datedEvents(): Promise<Event[]> {
  const client = getConvexClient();
  const events: Event[] = [];
  let cursor: string | null = null;
  for (
    let page = 0;
    page < MAX_PAGES && events.length < MAX_EVENTS;
    page += 1
  ) {
    const result: ListResult = await client.query(api.entries.queries.list, {
      excludeNews: true,
      paginationOpts: { numItems: PAGE_SIZE, cursor },
    });
    events.push(...result.page.filter(isEvent));
    if (result.isDone) break;
    cursor = result.continueCursor;
  }
  return events.slice(0, MAX_EVENTS);
}

const warsawFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Warsaw",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function inWarsaw(timestamp: number): { date: string; time: string } {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const { type, value } of warsawFormat.formatToParts(timestamp)) {
    parts[type] = value;
  }
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

// A start of 00:00 and an end of 23:59 in Warsaw mean that no time is known.
// The all-day end is exclusive: the day after the last one.
function span({ startsAt, endsAt }: Event) {
  const start = inWarsaw(startsAt);
  const end = endsAt === undefined ? undefined : inWarsaw(endsAt);
  if (start.time === "00:00" && (end === undefined || end.time === "23:59")) {
    const lastDay = Date.parse((end ?? start).date);
    return {
      allDay: true,
      start: new Date(start.date),
      end: new Date(lastDay + DAY_MS),
    };
  }
  const until = endsAt ?? startsAt + DEFAULT_DURATION_MS;
  return {
    start: new Date(startsAt),
    // DTEND must be later than DTSTART.
    end: until > startsAt ? new Date(until) : null,
  };
}

// The library escapes "\", ";", "," and line breaks, but lets control characters through.
function clean(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/(?![\t\n])[\p{Cc}\p{Surrogate}]/gu, "");
}

function toCalendar(events: Event[], site: string): string {
  const calendar = ical({
    name: "Kwadratowy Kompas",
    prodId: {
      company: "Kwadratowy Kompas",
      product: "events",
      language: "PL",
    },
  });
  for (const event of events) {
    const link = `${site}/w/${event.slug}`;
    calendar.createEvent({
      id: `${event.slug}@kwadratowy-kompas`,
      // The default is the time of the request, which would make every fetch differ.
      stamp: new Date(event.publishedAt),
      ...span(event),
      summary: clean(
        event.sponsored ? `[Sponsorowane] ${event.title}` : event.title,
      ),
      description: `${clean(event.summary)}\n\n${link}`,
      location: event.location ? clean(event.location) || null : null,
      url: link,
    });
  }
  return calendar.toString();
}

export async function GET(): Promise<Response> {
  try {
    const site = siteUrl();
    return new Response(toCalendar(await datedEvents(), site), {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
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
