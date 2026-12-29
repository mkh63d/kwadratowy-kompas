import { convexTest } from "convex-test";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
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

const setup = () => convexTest(schema, modules);
type T = ReturnType<typeof setup>;

async function errorCode(promise: Promise<unknown>) {
  const error: unknown = await promise.then(
    () => new Error("expected the call to be rejected"),
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data.code;
}

describe("accounts.queries.listAccounts", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const list = (
    asUser: Pick<T, "query">,
    numItems: number,
    cursor: string | null = null,
  ) =>
    asUser.query(api.accounts.queries.listAccounts, {
      paginationOpts: { numItems, cursor },
    });

  async function insertUser(t: T, role?: Role) {
    return t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", {});
      if (role) await ctx.db.insert("profiles", { userId, role });
      return userId;
    });
  }

  async function readAll(asUser: Pick<T, "query">, numItems: number) {
    const pages: Id<"users">[][] = [];
    let cursor: string | null = null;
    for (;;) {
      const result: Awaited<ReturnType<typeof list>> = await list(
        asUser,
        numItems,
        cursor,
      );
      pages.push(result.page.map((row) => row.userId));
      if (result.isDone) return pages;
      cursor = result.continueCursor;
    }
  }

  it("refuses a signed-out visitor", async () => {
    const t = setup();
    expect(await errorCode(list(t, 10))).toBe("unauthenticated");
  });

  it.each<Role>(["user", "moderator"])("forbids a %s", async (role) => {
    const t = setup();
    const { asUser } = await createUser(t, { role });
    expect(await errorCode(list(asUser, 10))).toBe("forbidden");
  });

  it("returns exactly the listed fields, newest first", async () => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    const { userId } = await createUser(t, { role: "moderator" });
    await t.run(async (ctx) => {
      await ctx.db.patch(userId, {
        email: "jan@example.com",
        emailVerificationTime: 1,
        name: "Jan",
        phone: "000",
        phoneVerificationTime: 1,
        image: "https://example.com/a.png",
        isAnonymous: false,
      });
      await ctx.db.insert("authAccounts", {
        userId,
        provider: "password",
        providerAccountId: "jan@example.com",
        secret: "made-up-hash",
      });
    });
    const [adminDoc, userDoc] = await t.run(async (ctx) => [
      await ctx.db.get(admin.userId),
      await ctx.db.get(userId),
    ]);

    const { page, isDone } = await list(admin.asUser, 10);

    expect(isDone).toBe(true);
    expect(page).toStrictEqual([
      {
        userId,
        email: "jan@example.com",
        emailConfirmed: true,
        role: "moderator",
        createdAt: userDoc?._creationTime,
      },
      {
        userId: admin.userId,
        emailConfirmed: false,
        role: "admin",
        createdAt: adminDoc?._creationTime,
      },
    ]);
  });

  it.each([
    ["a confirmed", 1],
    ["a confirmed (time zero)", 0],
    ["an unconfirmed", undefined],
  ])(
    "says emailConfirmed exactly when setRole raises %s user",
    async (_name, emailVerificationTime) => {
      const t = setup();
      const admin = await createUser(t, { role: "admin" });
      const { userId } = await createUser(t, { role: "user" });
      await t.run((ctx) => ctx.db.patch(userId, { emailVerificationTime }));
      const { page } = await list(admin.asUser, 10);
      const listed = page.find((row) => row.userId === userId);

      const raised = await admin.asUser
        .mutation(api.accounts.mutations.setRole, {
          userId,
          role: "moderator",
        })
        .then(
          () => true,
          () => false,
        );

      expect(listed?.emailConfirmed).toBe(raised);
      expect(raised).toBe(emailVerificationTime !== undefined);
    },
  );

  it("leaves out users without a profile and pages on past them", async () => {
    const t = setup();
    const oldest = await insertUser(t, "user");
    await insertUser(t);
    await insertUser(t);
    await insertUser(t);
    const middle = await insertUser(t, "moderator");
    const admin = await createUser(t, { role: "admin" });
    await insertUser(t);

    const pages = await readAll(admin.asUser, 2);

    expect(pages.flat()).toStrictEqual([admin.userId, middle, oldest]);
    const lengths = pages.map((page) => page.length);
    expect(lengths.slice(0, 4)).toStrictEqual([1, 1, 0, 1]);
  });

  it.each([
    [0, 1],
    [-3, 1],
    [Number.NaN, 1],
    [2.9, 2],
    [50, 50],
    [51, 50],
    [1000, 50],
    [Number.POSITIVE_INFINITY, 50],
  ])("reads a page of %s items as %s", async (numItems, size) => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    for (let i = 0; i < 50; i++) await insertUser(t, "user");
    expect((await list(admin.asUser, numItems)).page).toHaveLength(size);
  });

  it("lists an account created after the current time", async () => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.now();
    vi.setSystemTime(now + 60_000);
    const later = await insertUser(t, "user");
    vi.setSystemTime(now);

    const pages = await readAll(admin.asUser, 1);

    expect(pages.flat()).toStrictEqual([later, admin.userId]);
  });
});
