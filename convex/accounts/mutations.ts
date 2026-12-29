import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { v } from "convex/values";
import { components } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { roleValidator } from "../lib/enums";
import { appError } from "../lib/errors";
import { adminMutation } from "../lib/functions";
import { changeRole } from "../lib/roles";
import { assertEnabled } from "../lib/switches";

const MAX_SESSIONS_PER_CALL = 1000;

const rateLimiter = new RateLimiter(components.rateLimiter, {
  codeEmail: { kind: "token bucket", rate: 1, period: HOUR, capacity: 3 },
});

export const setRole = adminMutation({
  args: { userId: v.id("users"), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { userId, role }) => {
    await changeRole(ctx, { userId, to: role, by: ctx.viewer.userId });
    return null;
  },
});

export const endSessions = adminMutation({
  args: { userId: v.string() },
  returns: v.object({ ended: v.number() }),
  handler: async (ctx, { userId }) => {
    const id = ctx.db.normalizeId("users", userId);
    if (id === null || (await ctx.db.get(id)) === null) {
      appError("not_found", "user not found");
    }
    const sessions = await ctx.db
      .query("authSessions")
      .withIndex("userId", (q) => q.eq("userId", id))
      .take(MAX_SESSIONS_PER_CALL);
    for (const session of sessions) await ctx.db.delete(session._id);
    // `ended` equal to the cap means there may be more: call again.
    return { ended: sessions.length };
  },
});

export const reserveCodeEmail = internalMutation({
  args: { email: v.string(), newAccount: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { email, newAccount }) => {
    // The library refuses a closed sign-up only later, after it would already be counted.
    if (newAccount) await assertEnabled(ctx, "registration");
    const { ok } = await rateLimiter.limit(ctx, "codeEmail", { key: email });
    if (!ok) appError("rate_limited", "Too many code e-mails, try again later");
    return null;
  },
});
