import type { WithoutSystemFields } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { ArchiveReason, WithdrawReason } from "./enums";

export type ModerationLogRow = Omit<
  WithoutSystemFields<Doc<"moderationLog">>,
  "at" | "reason" | "entryId" | "rawItemId"
> & { reason?: ArchiveReason | WithdrawReason } & (
    | { entryId: Id<"entries">; rawItemId?: Id<"rawItems"> }
    | { entryId?: Id<"entries">; rawItemId: Id<"rawItems"> }
  );

export async function logModeration(
  ctx: MutationCtx,
  row: ModerationLogRow,
): Promise<void> {
  await ctx.db.insert("moderationLog", { ...row, at: Date.now() });
}
