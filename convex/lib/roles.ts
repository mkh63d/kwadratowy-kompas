import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { Role } from "./enums";
import { appError } from "./errors";

export async function changeRole(
  ctx: MutationCtx,
  { userId, to, by }: { userId: Id<"users">; to: Role; by?: Id<"users"> },
): Promise<void> {
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
  if (profile === null) appError("not_found", "User has no profile");

  const from = profile.role;
  if (from === to) return;
  if (from === "admin") await assertAnotherAdmin(ctx);
  if (to === "admin" || from === "user") {
    await assertEmailConfirmed(ctx, userId);
  }

  await ctx.db.patch(profile._id, { role: to });
  await ctx.db.insert("roleLog", { userId, from, to, at: Date.now(), by });
}

// Anyone can sign up with someone else's address; only a confirmed one proves ownership.
async function assertEmailConfirmed(ctx: MutationCtx, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (user?.emailVerificationTime === undefined) {
    appError("conflict", "The user has not confirmed their e-mail");
  }
}

async function assertAnotherAdmin(ctx: MutationCtx) {
  const admins = await ctx.db
    .query("profiles")
    .withIndex("by_role", (q) => q.eq("role", "admin"))
    .take(2);
  if (admins.length < 2) {
    appError("conflict", "The last admin cannot be demoted");
  }
}
