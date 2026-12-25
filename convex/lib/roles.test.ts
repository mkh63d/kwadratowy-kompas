import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import type { Role } from "./enums";
import { changeRole } from "./roles";
import { createUser } from "./testing/fixtures";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

function setup() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof setup>;

async function createConfirmedUser(t: T, role: Role) {
  const { userId } = await createUser(t, { role });
  await t.run((ctx) => ctx.db.patch(userId, { emailVerificationTime: 1 }));
  return { userId };
}

function change(
  t: T,
  args: { userId: Id<"users">; to: Role; by?: Id<"users"> },
) {
  return t.run((ctx) => changeRole(ctx, args));
}

function state(t: T) {
  return t.run(async (ctx) => ({
    roles: (await ctx.db.query("profiles").collect()).map(({ role }) => role),
    log: await ctx.db.query("roleLog").collect(),
  }));
}

async function errorCode(promise: Promise<unknown>) {
  const error: unknown = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data.code;
}

describe("changeRole", () => {
  it("changes the role and logs who did it", async () => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    const user = await createConfirmedUser(t, "user");
    const before = Date.now();

    await change(t, {
      userId: user.userId,
      to: "moderator",
      by: admin.userId,
    });

    const { roles, log } = await state(t);
    expect(roles).toStrictEqual(["admin", "moderator"]);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      userId: user.userId,
      from: "user",
      to: "moderator",
      by: admin.userId,
    });
    expect(log[0]?.at).toBeGreaterThanOrEqual(before);
  });

  it("logs a change without an author when `by` is absent", async () => {
    const t = setup();
    const { userId } = await createConfirmedUser(t, "user");
    await change(t, { userId, to: "admin" });
    const { log } = await state(t);
    expect(log).toHaveLength(1);
    expect(log[0]).not.toHaveProperty("by");
  });

  it.each<Role>(["user", "moderator"])(
    "refuses to demote the last admin to %s and writes nothing",
    async (to) => {
      const t = setup();
      const { userId } = await createUser(t, { role: "admin" });
      await createUser(t, { role: "moderator" });
      expect(await errorCode(change(t, { userId, to }))).toBe("conflict");
      expect(await state(t)).toStrictEqual({
        roles: ["admin", "moderator"],
        log: [],
      });
    },
  );

  it("demotes an admin while another one remains, then stops", async () => {
    const t = setup();
    const first = await createUser(t, { role: "admin" });
    const second = await createUser(t, { role: "admin" });
    await change(t, { userId: first.userId, to: "user" });
    expect(
      await errorCode(change(t, { userId: second.userId, to: "user" })),
    ).toBe("conflict");
    expect((await state(t)).roles).toStrictEqual(["user", "admin"]);
  });

  it("writes no log row when the role is unchanged, the last admin included", async () => {
    const t = setup();
    const { userId } = await createUser(t, { role: "admin" });
    await change(t, { userId, to: "admin" });
    expect(await state(t)).toStrictEqual({ roles: ["admin"], log: [] });
  });

  it.each<[Role, Role]>([
    ["user", "moderator"],
    ["user", "admin"],
    ["moderator", "admin"],
  ])(
    "refuses to raise an unconfirmed account from %s to %s",
    async (from, to) => {
      const t = setup();
      const { userId } = await createUser(t, { role: from });
      expect(await errorCode(change(t, { userId, to }))).toBe("conflict");
      expect(await state(t)).toStrictEqual({ roles: [from], log: [] });
    },
  );

  it.each<[Role, Role]>([
    ["admin", "moderator"],
    ["admin", "user"],
    ["moderator", "user"],
  ])("lowers an unconfirmed account from %s to %s", async (from, to) => {
    const t = setup();
    await createUser(t, { role: "admin" });
    const { userId } = await createUser(t, { role: from });
    await change(t, { userId, to });
    expect((await state(t)).roles).toStrictEqual(["admin", to]);
  });

  it("throws not_found for a user without a profile", async () => {
    const t = setup();
    const userId = await t.run((ctx) => ctx.db.insert("users", {}));
    expect(await errorCode(change(t, { userId, to: "admin" }))).toBe(
      "not_found",
    );
  });
});
