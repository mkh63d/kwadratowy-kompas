import { v } from "convex/values";
import { z } from "zod";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { insertEntry, patchEntry, publishEntry } from "../lib/entries";
import { hasEnded } from "../lib/entryDates";
import { appError } from "../lib/errors";
import { moderatorMutation } from "../lib/functions";
import { transitionRawItem } from "../lib/rawItems";
import { EntryFields } from "./contract";

const MANUAL_SOURCE_KEY = "manual";

function parse<Output>(schema: z.ZodType<Output>, value: unknown): Output {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map(
    ({ path, message }) => `${path.join(".")}: ${message}`,
  );
  appError("invalid", issues.join("; "));
}

async function requireUnusedRawItem(ctx: MutationCtx, rawItemId: string) {
  const id = ctx.db.normalizeId("rawItems", rawItemId);
  const item = id === null ? null : await ctx.db.get(id);
  if (item === null) appError("not_found", "raw item not found");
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

    const entryId = await insertEntry(ctx, {
      ...entry,
      sourceKey: item?.sourceKey ?? MANUAL_SOURCE_KEY,
      sourceRef: item?.externalId,
      rawItemId: item?._id,
      createdBy: by,
    });
    if (noCrosspost)
      await patchEntry(ctx, entryId, { noCrosspost: true }, { by });
    if (publish) await publishEntry(ctx, entryId, { by });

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
    const id = ctx.db.normalizeId("entries", entryId);
    const entry = id === null ? null : await ctx.db.get(id);
    if (entry === null) appError("not_found", "entry not found");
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
    await patchEntry(
      ctx,
      entry._id,
      Object.fromEntries(changedFields.map((field) => [field, next[field]])),
      { by: ctx.viewer.userId },
    );
    return null;
  },
});
