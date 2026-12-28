import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { Role } from "../lib/enums";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const SOURCE = "example-scraper";
const NOW = Date.UTC(2026, 11, 1, 6, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const ADMINS = ["ala@example.org", "olek@example.org"];
const SWITCHES = [
  "scraping",
  `scraping.source:${SOURCE}`,
  `ingest.source:${SOURCE}`,
];

type Mail = { to: string; subject: string; text: string };

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("EMAIL_PROVIDER", "resend");
  vi.stubEnv("EMAIL_API_KEY", "invented");
  vi.stubEnv("EMAIL_FROM", "Kompas <noreply@example.org>");
  fetchMock
    .mockReset()
    .mockImplementation(() => Promise.resolve(new Response("{}")));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function addUser(
  t: ReturnType<typeof convexTest<typeof schema.tables>>,
  role: Role,
  email?: string,
) {
  await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    await ctx.db.insert("profiles", { userId, role });
  });
}

function addSource(
  t: ReturnType<typeof convexTest<typeof schema.tables>>,
  fields: Partial<Doc<"sources">> = {},
) {
  return t.run((ctx) =>
    ctx.db.insert("sources", {
      key: SOURCE,
      name: "Przykładowe źródło",
      kind: "scraper",
      noCrosspost: false,
      newsSiteOnly: false,
      ...fields,
    }),
  );
}

async function newTest() {
  const t = convexTest(schema, modules);
  for (const email of ADMINS) await addUser(t, "admin", email);
  await addUser(t, "moderator", "moderator@example.org");
  await addUser(t, "user", "user@example.org");
  return t;
}

type T = Awaited<ReturnType<typeof newTest>>;

async function withToken(fields: Partial<Doc<"sources">> = {}) {
  const t = await newTest();
  await addSource(t, fields);
  await t.action(internal.sources.cli.rotateIngestToken, { sourceKey: SOURCE });
  return t;
}

async function check(t: T) {
  await t.mutation(internal.sources.crons.checkHealth, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function checkAt(t: T, at: number) {
  vi.setSystemTime(at);
  fetchMock.mockClear();
  await check(t);
  return mails();
}

function mails(): Mail[] {
  return fetchMock.mock.calls.map(
    ([, init]) => JSON.parse(init?.body as string) as Mail,
  );
}

const recipients = (sent: Mail[]) => sent.map((mail) => mail.to).sort();

function finish(t: T, foundCount: number, error?: string) {
  return t.mutation(internal.sources.mutations.reportRun, {
    sourceKey: SOURCE,
    foundCount,
    error,
  });
}

// Read back: convex-test can stamp a row a millisecond ahead of the fake clock.
async function issuedAt(t: T) {
  return (await row(t)).ingestTokenRotatedAt!;
}

function setSwitch(t: T, key: string, enabled: boolean) {
  return t.mutation(internal.switches.cli.set, { key, enabled });
}

function row(t: T) {
  return t.run(async (ctx) => (await ctx.db.query("sources").collect())[0]!);
}

describe("stale-source limit", () => {
  it("alerts every admin, and nobody else, only after more than 8 days", async () => {
    const t = await withToken();
    const limit = (await issuedAt(t)) + 8 * DAY;

    expect(await checkAt(t, limit - 1)).toEqual([]);
    expect(await checkAt(t, limit)).toEqual([]);
    expect(await row(t)).not.toHaveProperty("healthAlertedAt");

    const sent = await checkAt(t, limit + 1);
    expect(recipients(sent)).toEqual(ADMINS);
    expect((await row(t)).healthAlertedAt).toBe(limit + 1);
  });

  it("repeats only after more than 7 days", async () => {
    const t = await withToken();
    const first = NOW + 9 * DAY;
    expect(await checkAt(t, first)).toHaveLength(2);

    expect(await checkAt(t, first + DAY)).toEqual([]);
    expect(await checkAt(t, first + 7 * DAY - 1)).toEqual([]);
    expect(await checkAt(t, first + 7 * DAY)).toEqual([]);
    expect((await row(t)).healthAlertedAt).toBe(first);

    expect(await checkAt(t, first + 7 * DAY + 1)).toHaveLength(2);
    expect(await checkAt(t, first + 8 * DAY)).toEqual([]);
  });

  it("alerts again at once after a recovery and a new outage", async () => {
    const t = await withToken();
    expect(await checkAt(t, NOW + 9 * DAY)).toHaveLength(2);

    const recovery = NOW + 9 * DAY + 1;
    vi.setSystemTime(recovery);
    await finish(t, 1);
    expect(await row(t)).not.toHaveProperty("healthAlertedAt");

    expect(await checkAt(t, recovery + 8 * DAY)).toEqual([]);
    expect(await checkAt(t, recovery + 8 * DAY + 1)).toHaveLength(2);
  });

  it("stays silent while weekly runs find entries, even when one starts 20 hours late", async () => {
    const t = await withToken();
    fetchMock.mockClear();
    const HOUR = DAY / 24;
    const runHours = [5, 7 * 24 + 25, 14 * 24 + 5];

    for (let hour = 0; hour <= 21 * 24; hour++) {
      vi.setSystemTime(NOW + hour * HOUR);
      if (runHours.includes(hour)) await finish(t, 9);
      if (hour % 24 === 0) await check(t);
    }

    expect(mails()).toEqual([]);
  });

  it("sends exactly one e-mail per admin while every daily run finds entries and fails", async () => {
    const t = await withToken();
    fetchMock.mockClear();

    for (let day = 0; day <= 12; day++) {
      vi.setSystemTime(NOW + day * DAY);
      await finish(t, 9, "news:no_body");
      vi.setSystemTime(NOW + day * DAY + 1000);
      await check(t);
    }

    expect(recipients(mails())).toEqual(ADMINS);
    expect((await row(t)).healthAlertedAt).toBe(NOW + 8 * DAY + 1000);
  });
});

describe("which sources are checked", () => {
  it.each(SWITCHES)("stays silent while %s is off", async (switchName) => {
    const t = await withToken();
    await setSwitch(t, switchName, false);

    expect(await checkAt(t, NOW + 30 * DAY)).toEqual([]);
    expect(await row(t)).not.toHaveProperty("healthAlertedAt");
  });

  it("stays silent for a source with no token and no run", async () => {
    const t = await newTest();
    await addSource(t);

    expect(await checkAt(t, NOW + 30 * DAY)).toEqual([]);
  });

  it.each(["whatsapp", "manual", "form"] as const)(
    "ignores a source of kind %s",
    async (kind) => {
      const t = await newTest();
      await addSource(t, { kind, lastRunAt: NOW });

      expect(await checkAt(t, NOW + 30 * DAY)).toEqual([]);
    },
  );

  it("skips a row whose key no switch accepts and still alerts the others", async () => {
    const t = await newTest();
    await addSource(t, { key: "bad_key", lastRunAt: NOW });
    await addSource(t, { lastRunAt: NOW });

    expect(await checkAt(t, NOW + 9 * DAY)).toHaveLength(2);
  });

  it("alerts each stale source on its own", async () => {
    const t = await newTest();
    await addSource(t, { lastRunAt: NOW });
    await addSource(t, { key: "other-scraper", lastRunAt: NOW });

    expect(await checkAt(t, NOW + 9 * DAY)).toHaveLength(4);
  });
});

describe("reference time", () => {
  async function expectStaleAfter(t: T, reference: number) {
    expect(await checkAt(t, reference + 8 * DAY)).toEqual([]);
    expect(await checkAt(t, reference + 8 * DAY + 1)).toHaveLength(2);
  }

  it("is the token issue when there was never a run", async () => {
    vi.setSystemTime(NOW - 10 * DAY);
    const t = await newTest();
    await addSource(t);
    vi.setSystemTime(NOW);
    await t.action(internal.sources.cli.rotateIngestToken, {
      sourceKey: SOURCE,
    });
    expect((await row(t)).ingestTokenRotatedAt).toBe(NOW);

    await expectStaleAfter(t, NOW);
  });

  it("is the last good run when there is one", async () => {
    const t = await withToken();
    vi.setSystemTime(NOW + 10 * DAY);
    await finish(t, 5);

    await expectStaleAfter(t, NOW + 10 * DAY);
  });

  it("is the token issue when no run was free of errors", async () => {
    const t = await withToken();
    const issued = await issuedAt(t);
    vi.setSystemTime(NOW + 2 * DAY);
    await finish(t, 9, "news:no_body");
    await finish(t, 0);

    await expectStaleAfter(t, issued);
  });

  it("stays the last good run when the token is rotated later", async () => {
    const t = await withToken();
    vi.setSystemTime(NOW);
    await finish(t, 5);
    const { lastOkAt } = await row(t);
    vi.setSystemTime(NOW + 2 * DAY);
    await t.action(internal.sources.cli.rotateIngestToken, {
      sourceKey: SOURCE,
    });

    await expectStaleAfter(t, lastOkAt!);
  });

  it("is the creation of the source once its token is revoked after runs that failed", async () => {
    const t = await withToken();
    await finish(t, 0, "news:empty_list");
    await t.mutation(internal.sources.cli.revokeIngestToken, {
      sourceKey: SOURCE,
    });

    await expectStaleAfter(t, (await row(t))._creationTime);
  });

  it("stays the last good run once the token is revoked", async () => {
    const t = await withToken();
    vi.setSystemTime(NOW + DAY);
    await finish(t, 5);
    await t.mutation(internal.sources.cli.revokeIngestToken, {
      sourceKey: SOURCE,
    });

    await expectStaleAfter(t, NOW + DAY);
  });

  it.each(SWITCHES)(
    "moves to the time %s was switched back on, the others having no row",
    async (switchName) => {
      const t = await withToken();
      await setSwitch(t, switchName, false);
      vi.setSystemTime(NOW + 5 * DAY);
      await setSwitch(t, switchName, true);
      const stored = await t.run((ctx) => ctx.db.query("switches").collect());
      expect(stored.map((s) => s.key)).toEqual([switchName]);

      await expectStaleAfter(t, NOW + 5 * DAY);
    },
  );

  it("takes the newest change of the three switches", async () => {
    const t = await withToken();
    const [first, second, third] = SWITCHES as [string, string, string];
    for (const [day, switchName] of [third, first, second].entries()) {
      vi.setSystemTime(NOW + day * DAY);
      await setSwitch(t, switchName, false);
      await setSwitch(t, switchName, true);
    }

    await expectStaleAfter(t, NOW + 2 * DAY);
  });

  it("ignores a switch that is older than the last good run", async () => {
    const t = await withToken();
    await setSwitch(t, "scraping", false);
    await setSwitch(t, "scraping", true);
    vi.setSystemTime(NOW + DAY);
    await finish(t, 5);

    await expectStaleAfter(t, NOW + DAY);
  });
});

describe("the e-mail", () => {
  it("is in Polish and names the source, both runs and the last error", async () => {
    const t = await withToken();
    vi.setSystemTime(NOW + DAY);
    await finish(t, 5);
    vi.setSystemTime(NOW + 2 * DAY);
    await finish(t, 0, "news:empty_list");

    const [mail] = await checkAt(t, NOW + 10 * DAY);

    expect(mail!.subject).toBe(
      "Kompas: źródło „Przykładowe źródło” wymaga sprawdzenia",
    );
    expect(mail!.text).toContain(`(klucz: ${SOURCE}) od ponad 8 dni`);
    expect(mail!.text).toContain("Ostatni przebieg: 2026-12-03 06:00 UTC\n");
    expect(mail!.text).toContain(
      "Ostatni przebieg bez błędu, który coś znalazł: 2026-12-02 06:00 UTC\n",
    );
    expect(mail!.text).toContain(
      "Ostatni błąd (treść od nadawcy): news:empty_list\n",
    );
  });

  it("says when there was no run yet", async () => {
    const t = await withToken();

    const [mail] = await checkAt(t, NOW + 9 * DAY);

    expect(mail!.text).toContain("Ostatni przebieg: jeszcze żadnego nie było");
    expect(mail!.text).toContain(
      "Ostatni przebieg bez błędu, który coś znalazł: jeszcze żadnego nie było",
    );
    expect(mail!.text).toContain(
      "Liczba wpisów znalezionych w ostatnim przebiegu: brak, nie było jeszcze przebiegu\n",
    );
    expect(mail!.text).toContain("Ostatni błąd (treść od nadawcy): brak");
  });

  it("shows an empty list in every run as the cause", async () => {
    const t = await withToken();
    fetchMock.mockClear();

    for (let day = 0; day <= 8; day++) {
      vi.setSystemTime(NOW + day * DAY);
      await finish(t, 0);
      vi.setSystemTime(NOW + day * DAY + 1000);
      await check(t);
    }

    expect(mails().map((mail) => mail.text)).toEqual(
      ADMINS.map(() =>
        [
          `Źródło „Przykładowe źródło” (klucz: ${SOURCE}) od ponad 8 dni nie miało przebiegu bez błędu, który coś znalazł.`,
          "",
          "Ostatni przebieg: 2026-12-09 06:00 UTC",
          "Liczba wpisów znalezionych w ostatnim przebiegu: 0",
          "Ostatni przebieg bez błędu, który coś znalazł: jeszcze żadnego nie było",
          "Ostatni błąd (treść od nadawcy): brak",
          "",
          "Sprawdź, czy scraper działa. Jeśli nic się nie zmieni, przypomnimy po ponad 7 dniach.",
        ].join("\n"),
      ),
    );
  });

  it("keeps a source name with a line break on one line", async () => {
    const t = await withToken({ name: "Pierwsza\r\nDruga" });

    const [mail] = await checkAt(t, NOW + 9 * DAY);

    expect(mail!.subject).toBe(
      "Kompas: źródło „Pierwsza Druga” wymaga sprawdzenia",
    );
    expect(mail!.text.split("\n")[0]).toContain("Źródło „Pierwsza Druga” (");
  });

  it("keeps the reported error on its line and out of the subject", async () => {
    const t = await withToken();
    await finish(t, 0, "boom\r\nOstatni przebieg bez błędu:\u2028dziś\u202e!");

    const [mail] = await checkAt(t, NOW + 9 * DAY);

    expect(mail!.text).toContain(
      "Ostatni błąd (treść od nadawcy): boom Ostatni przebieg bez błędu: dziś !\n",
    );
    expect(mail!.subject).not.toContain("boom");
    expect(mail).not.toHaveProperty("html");
  });
});

describe("internal.sources.actions.sendHealthAlert", () => {
  const send = (t: T, sourceKey = SOURCE) =>
    t.action(internal.sources.actions.sendHealthAlert, { sourceKey });

  it.each([
    ["rejects", () => Promise.resolve(new Response("no", { status: 422 }))],
    ["is unreachable for", () => Promise.reject(new TypeError("down"))],
  ])(
    "reaches the others when the provider %s one of them",
    async (_case, failure) => {
      const t = await withToken({ lastError: "reported-text" });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      fetchMock.mockImplementationOnce(failure);

      await expect(send(t)).resolves.toBeNull();

      expect(recipients(mails())).toEqual(ADMINS);
      expect(logged).toHaveBeenCalledOnce();
      const line = String(logged.mock.calls[0]);
      expect(line).toContain(SOURCE);
      expect(line).not.toContain("@");
      expect(line).not.toContain("reported-text");
    },
  );

  it("does not log what an unexpected error says", async () => {
    const t = await withToken();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("EMAIL_PROVIDER", "log");
    vi.stubEnv("SITE_URL", "http://localhost:5173");
    vi.spyOn(console, "log").mockImplementation(() => {
      throw new Error(`cannot print ${ADMINS[0]}`);
    });

    await expect(send(t)).resolves.toBeNull();

    expect(logged.mock.calls.map(String)).toEqual(
      ADMINS.map(
        () =>
          `sources: alert about ${SOURCE} not sent to one admin: unexpected error`,
      ),
    );
  });

  it("skips an admin without an e-mail address", async () => {
    const t = await withToken();
    await addUser(t, "admin");

    await send(t);

    expect(recipients(mails())).toEqual(ADMINS);
  });

  it("sends nothing when there is no admin", async () => {
    const t = convexTest(schema, modules);
    await addSource(t);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(send(t)).resolves.toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warned).toHaveBeenCalledOnce();
  });

  it("sends nothing for a source that is gone", async () => {
    const t = await newTest();

    await expect(send(t, "no-such-source")).resolves.toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
