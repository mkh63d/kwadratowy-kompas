import { convexTest } from "convex-test";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { describe, expect, expectTypeOf, it } from "vitest";
import { api } from "../_generated/api";
import type { Role } from "../lib/enums";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

type Me = typeof api.accounts.queries.me;

describe("accounts.queries.me", () => {
  it("returns null to a signed-out visitor", async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.accounts.queries.me, {})).resolves.toBeNull();
  });

  it("returns null to a signed-in user without a profile", async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert("users", { email: "jan@example.com" }),
    );
    const asUser = t.withIdentity({ subject: `${userId}|session` });
    await expect(asUser.query(api.accounts.queries.me, {})).resolves.toBeNull();
  });

  it.each<Role>(["user", "moderator", "admin"])(
    "returns the caller's own role and e-mail: %s",
    async (role) => {
      const t = convexTest(schema, modules);
      const other = await createUser(t, { role: "admin" });
      const { userId, asUser } = await createUser(t, { role });
      await t.run(async (ctx) => {
        await ctx.db.patch(other.userId, { email: "ola@example.com" });
        await ctx.db.patch(userId, { email: "jan@example.com" });
      });
      await expect(
        asUser.query(api.accounts.queries.me, {}),
      ).resolves.toStrictEqual({ role, email: "jan@example.com" });
    },
  );

  it("leaves the e-mail out for an account without one", async () => {
    const t = convexTest(schema, modules);
    const { asUser } = await createUser(t, { role: "user" });
    await expect(
      asUser.query(api.accounts.queries.me, {}),
    ).resolves.toStrictEqual({ role: "user" });
  });

  it("takes no arguments and gives clients the final return type", () => {
    expectTypeOf<keyof FunctionArgs<Me>>().toEqualTypeOf<never>();
    expectTypeOf<FunctionReturnType<Me>>().toEqualTypeOf<{
      role: Role;
      email?: string;
    } | null>();
  });
});
