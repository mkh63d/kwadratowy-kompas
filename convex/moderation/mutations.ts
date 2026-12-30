import { v } from "convex/values";
import { z } from "zod";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { startRun } from "../extraction/run";
import * as lifecycle from "../lib/entries";
import { hasEnded } from "../lib/entryDates";
import { appError } from "../lib/errors";
import { moderatorMutation } from "../lib/functions";
import { logModeration } from "../lib/moderationLog";
import { transitionRawItem } from "../lib/rawItems";
import { isEnabled } from "../lib/switches";
import { EntryFields } from "./contract";
import { isErased } from "./erased";
import { fillRefusal } from "./queries";

const MANUAL_SOURCE_KEY = "manual";

function parse<Output>(schema: z.ZodType<Output>, value: unknown): Output {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map(
    ({ path, message }) => `${path.join(".")}: ${message}`,
  );
  appError("invalid", issues.join("; "));
}

async function requireEntry(ctx: MutationCtx, entryId: string) {
  const id = ctx.db.normalizeId("entries", entryId);
  const entry = id === null ? null : await ctx.db.get(id);
  if (entry === null) appError("not_found", "entry not found");
  return entry;
}

async function requireRawItem(ctx: MutationCtx, rawItemId: string) {
  const id = ctx.db.normalizeId("rawItems", rawItemId);
  const item = id === null ? null : await ctx.db.get(id);
  if (item === null) appError("not_found", "raw item not found");
  return item;
}

async function requireUnusedRawItem(ctx: MutationCtx, rawItemId: string) {
  const item = await requireRawItem(ctx, rawItemId);
  // Before the fields are parsed, so that a used item is `conflict` also with bad fields.
  if (item.state !== "waiting_ai" && item.state !== "manual")
    appError("conflict", `The raw item is already ${item.state}`);
  return item;
}

export const createEntry = moderatorMutation({
  args: {
    // Checked by `EntryFields`, so that a bad value is `invalid` like every other one.
    fields: v.any(),
    publish: v.boolean(),
    rawItemId: v.optional(v.string()),
  },
  returns: v.object({ entryId: v.id("entries"), slug: v.string() }),
  handler: async (ctx, { fields, publish, rawItemId }) => {
    const by = ctx.viewer.userId;
    const item =
      rawItemId === undefined
        ? undefined
        : await requireUnusedRawItem(ctx, rawItemId);
    const { noCrosspost, ...entry } = parse(EntryFields, fields);
    if (publish && hasEnded(entry, Date.now()))
      appError("invalid", "The entry has already ended");

    const entryId = await lifecycle.insertEntry(ctx, {
      ...entry,
      sourceKey: item?.sourceKey ?? MANUAL_SOURCE_KEY,
      sourceRef: item?.externalId,
      rawItemId: item?._id,
      createdBy: by,
    });
    if (noCrosspost)
      await lifecycle.patchEntry(ctx, entryId, { noCrosspost: true }, { by });
    if (publish) await lifecycle.publishEntry(ctx, entryId, { by });

    if (item !== undefined) {
      if (item.state === "waiting_ai")
        await transitionRawItem(ctx, item._id, "manual");
      await transitionRawItem(ctx, item._id, "processed", { entryId });
    }

    const { slug } = (await ctx.db.get(entryId))!;
    return { entryId, slug };
  },
});

const Changes = z.record(z.string(), z.unknown());

const OPTIONAL_FIELDS: ReadonlySet<string> = new Set(
  Object.entries(EntryFields.shape)
    .filter(([, schema]) => schema.safeParse(undefined).success)
    .map(([field]) => field),
);
// Stored as required, so there is nothing to empty.
const NEVER_EMPTIED: ReadonlySet<string> = new Set([
  "tags",
  "sponsored",
  "noCrosspost",
]);

function patchedFields(
  entry: Doc<"entries">,
  changes: Record<string, unknown>,
): EntryFields {
  const merged: Record<string, unknown> = {};
  for (const field of Object.keys(EntryFields.shape)) {
    const value = (entry as Record<string, unknown>)[field];
    if (value !== undefined) merged[field] = value;
  }
  for (const [field, value] of Object.entries(changes)) {
    const empties =
      value === null && OPTIONAL_FIELDS.has(field) && !NEVER_EMPTIED.has(field);
    if (empties) delete merged[field];
    else merged[field] = value;
  }
  return parse(EntryFields, merged);
}

export const updateEntry = moderatorMutation({
  args: {
    entryId: v.string(),
    expectedUpdatedAt: v.number(),
    patch: v.any(),
  },
  returns: v.null(),
  handler: async (ctx, { entryId, expectedUpdatedAt, patch }) => {
    const entry = await requireEntry(ctx, entryId);
    if (entry.status === "rejected" || entry.status === "withdrawn")
      appError("conflict", `Not allowed for a ${entry.status} entry`);
    // A second write in the same millisecond would leave `updatedAt` as it is, and the next
    // person holding the old value would overwrite this change.
    if (
      entry.updatedAt !== expectedUpdatedAt ||
      Date.now() <= entry.updatedAt
    ) {
      appError("conflict", "The entry changed in the meantime");
    }

    const changes = parse(Changes, patch);
    const changedFields = Object.keys(changes);
    if (changedFields.length === 0) return null;

    const next: Record<string, unknown> = patchedFields(entry, changes);
    await lifecycle.patchEntry(
      ctx,
      entry._id,
      Object.fromEntries(changedFields.map((field) => [field, next[field]])),
      { by: ctx.viewer.userId },
    );
    return null;
  },
});

export const publishEntry = moderatorMutation({
  args: { entryId: v.string() },
  returns: v.null(),
  handler: async (ctx, { entryId }) => {
    const entry = await requireEntry(ctx, entryId);
    await lifecycle.publishEntry(ctx, entry._id, { by: ctx.viewer.userId });
    // After the helper, so that a wrong status is `conflict` also for an ended entry.
    if (hasEnded(entry, Date.now()))
      appError("invalid", "The entry has already ended");
    return null;
  },
});

export const rejectEntry = moderatorMutation({
  args: { entryId: v.string() },
  returns: v.null(),
  handler: async (ctx, { entryId }) => {
    const { _id } = await requireEntry(ctx, entryId);
    await lifecycle.rejectEntry(ctx, _id, { by: ctx.viewer.userId });
    return null;
  },
});

export const archiveEntry = moderatorMutation({
  args: {
    entryId: v.string(),
    // `expired` is left to the daily archiving.
    reason: v.union(v.literal("cancelled"), v.literal("manual")),
  },
  returns: v.null(),
  handler: async (ctx, { entryId, reason }) => {
    const { _id } = await requireEntry(ctx, entryId);
    await lifecycle.archiveEntry(ctx, _id, reason, { by: ctx.viewer.userId });
    return null;
  },
});

export const withdrawEntry = moderatorMutation({
  args: {
    entryId: v.string(),
    // `duplicate` comes only from merging, which also records the other entry.
    reason: v.union(v.literal("error"), v.literal("spam"), v.literal("legal")),
  },
  returns: v.null(),
  handler: async (ctx, { entryId, reason }) => {
    const { _id } = await requireEntry(ctx, entryId);
    await lifecycle.withdrawEntry(ctx, _id, reason, { by: ctx.viewer.userId });
    return null;
  },
});

// An ended entry that is not archived yet can be featured too: the spec refuses only a time that
// is not in the future, and the public list leaves ended entries out anyway.
export const setFeatured = moderatorMutation({
  args: { entryId: v.string(), until: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { entryId, until }) => {
    const { _id } = await requireEntry(ctx, entryId);
    await lifecycle.setFeatured(ctx, _id, until, { by: ctx.viewer.userId });
    // After the helper, so that a wrong status is `conflict` also for such a time. `Infinity` and
    // numbers past the date range pass the helper, and no screen could show them.
    if (until !== null && Number.isNaN(new Date(until).getTime()))
      appError("invalid", "featuredUntil must be a date");
    return null;
  },
});

// A target that is not public is allowed too: merging a published duplicate into it takes the event
// off the site until the target is published, so the screen should warn before that.
export const mergeEntries = moderatorMutation({
  args: { duplicateId: v.string(), targetId: v.string() },
  returns: v.null(),
  handler: async (ctx, { duplicateId, targetId }) => {
    const duplicate = await requireEntry(ctx, duplicateId);
    const target = await requireEntry(ctx, targetId);
    await lifecycle.mergeEntry(ctx, duplicate._id, target._id, {
      by: ctx.viewer.userId,
    });
    return null;
  },
});

export const fillRawItem = moderatorMutation({
  args: { rawItemId: v.string() },
  returns: v.null(),
  handler: async (ctx, { rawItemId }) => {
    const item = await requireRawItem(ctx, rawItemId);
    const aiOn = await isEnabled(ctx, "ai");
    const refusal = fillRefusal(item, aiOn, Date.now());
    if (refusal !== null) appError(refusal.code, refusal.message);

    if (item.state === "manual")
      await transitionRawItem(ctx, item._id, "waiting_ai");
    // Throwing rolls the move and the claim back, so the earlier result stays.
    const started = await startRun(ctx, item._id);
    if (started === "busy") appError("conflict", "The raw item is being read");
    if (started === "limit")
      appError("rate_limited", "The daily AI limit is used up");
    return null;
  },
});

export const dismissRawItem = moderatorMutation({
  args: { rawItemId: v.string() },
  returns: v.null(),
  handler: async (ctx, { rawItemId }) => {
    const { _id, state } = await requireRawItem(ctx, rawItemId);
    if (state === "waiting_ai") await transitionRawItem(ctx, _id, "manual");
    await transitionRawItem(ctx, _id, "discarded", {
      discardReason: "dismissed",
    });
    await logModeration(ctx, {
      action: "dismiss",
      by: ctx.viewer.userId,
      rawItemId: _id,
    });
    return null;
  },
});

export const reopenRawItem = moderatorMutation({
  args: { rawItemId: v.string() },
  returns: v.null(),
  handler: async (ctx, { rawItemId }) => {
    const item = await requireRawItem(ctx, rawItemId);
    // `waiting_ai → manual` is an allowed move too, but it is not a reopening.
    if (item.state !== "discarded")
      appError("conflict", `The raw item is ${item.state}, not discarded`);
    if (isErased(item)) appError("conflict", "The raw item was erased");
    await transitionRawItem(ctx, item._id, "manual");
    await logModeration(ctx, {
      action: "reopen",
      by: ctx.viewer.userId,
      rawItemId: item._id,
    });
    return null;
  },
});
