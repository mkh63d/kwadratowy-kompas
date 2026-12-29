// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../../convex/_generated/api";
import { setSwitch } from "../../../convex/lib/switches";
import schema from "../../../convex/schema";
import { presenceOf, type Shown } from "./mergeVisibility";

const modules = import.meta.glob([
  "../../../convex/**/*.*s",
  "!../../../convex/**/*.test.*s",
]);

const STATUSES = [
  "pending",
  "published",
  "archived",
  "rejected",
  "withdrawn",
] as const;
const PAST = Date.UTC(2020, 0, 1);
const FUTURE = Date.UTC(2090, 0, 1);

const CASES = STATUSES.flatMap((status) =>
  [false, true].flatMap((sponsored) =>
    [PAST, FUTURE].flatMap((deadline) =>
      [false, true].map((sponsoring) => ({
        status,
        sponsored,
        deadline,
        sponsoring,
      })),
    ),
  ),
);

describe("presenceOf", () => {
  it.each(CASES)(
    "agrees with the public queries for %o",
    async ({ sponsoring, ...patch }) => {
      const t = convexTest(schema, modules);
      const entry: Shown = { type: "konkurs", ...patch };
      await t.run(async (ctx) => {
        await setSwitch(ctx, { key: "sponsoring", enabled: sponsoring });
        await ctx.db.insert("entries", {
          ...entry,
          slug: "nabor",
          title: "Nabór",
          summary: "Krótko",
          searchText: "nabor",
          tags: [],
          sourceKey: "manual",
          attributionSourceKeys: [],
          noCrosspost: false,
          discordPing: false,
          publishedAt: PAST,
          sortAt: entry.deadline!,
          updatedAt: PAST,
        });
      });
      const list = await t.query(api.entries.queries.list, {
        paginationOpts: { numItems: 10, cursor: null },
      });
      const page = await t.query(api.entries.queries.getBySlug, {
        slug: "nabor",
      });
      expect(presenceOf(entry, sponsoring, Date.now())).toStrictEqual({
        listed: list.page.length === 1,
        page: page !== null,
      });
    },
  );
});
