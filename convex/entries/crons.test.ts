import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { describe, expect, it } from "vitest";
import { internal } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

type Crons = typeof internal.entries.crons;

// `Required` makes tsc fail here when an arg is added, removed or renamed.
const EXPIRE_ARGS: Required<FunctionArgs<Crons["expireFeatured"]>> = {
  cursor: "next",
};
const ARCHIVE_ARGS: Required<FunctionArgs<Crons["archivePastDeadline"]>> = {
  cursor: "next",
};

describe("entries.crons stubs", () => {
  it("run with the empty args of the registered crons and with a cursor", async () => {
    const t = convexTest(schema, modules);
    for (const args of [{}, EXPIRE_ARGS]) {
      await expect(
        t.mutation(internal.entries.crons.expireFeatured, args),
      ).resolves.toBeNull();
    }
    for (const args of [{}, ARCHIVE_ARGS]) {
      await expect(
        t.mutation(internal.entries.crons.archivePastDeadline, args),
      ).resolves.toBeNull();
    }
  });
});
