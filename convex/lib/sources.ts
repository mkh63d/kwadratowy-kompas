import type { QueryCtx } from "../_generated/server";

export function getSourceByKey(ctx: Pick<QueryCtx, "db">, key: string) {
  return ctx.db
    .query("sources")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}
