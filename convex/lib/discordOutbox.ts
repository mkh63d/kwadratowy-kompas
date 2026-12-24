import type { Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { discordTables } from "../discord/tables";
import { outboxActionValidator, type OutboxAction } from "./enums";
import { appError } from "./errors";
import { randomAlphanumeric } from "./random";
import {
  isEnabled,
  isValidSwitchKey,
  type BacklogMode,
  type SwitchKey,
} from "./switches";
import { isListed, isSiteOnly } from "./visibility";

type SkipReason = NonNullable<
  Infer<typeof discordTables.discordOutbox.validator.fields.skipReason>
>;

export type Route = { channelId: string; crosspost: boolean };

export type EnqueueResult =
  | {
      kind: "queued" | "paused" | "coalesced";
      outboxId: Id<"discordOutbox">;
    }
  | {
      kind: "skipped";
      reason:
        | "no_route"
        | "no_post"
        | "no_crosspost"
        | "sponsoring_off"
        | "not_published"
        | "cancelled_create";
    };

type ReadCtx = Pick<QueryCtx, "db">;

type RoutedEntry = Pick<
  Doc<"entries">,
  "_id" | "type" | "tags" | "cost" | "sponsored" | "discordChannelOverride"
>;

const NONCE_LENGTH = 20;

const SUPERSEDED_BY_DELETE = outboxActionValidator.members
  .map((member) => member.value)
  .filter((action) => action !== "delete");

// Teardown must reach posts of entries that are no longer listed (§8.4), and a backlog "skip"
// must not lose it: nothing could enqueue it again.
const TEARDOWN: ReadonlySet<OutboxAction> = new Set([
  "unpin",
  "archive",
  "delete",
]);

function skipped(
  reason: Extract<EnqueueResult, { kind: "skipped" }>["reason"],
): EnqueueResult {
  return { kind: "skipped", reason };
}

async function channelAllowsCrosspost(
  ctx: ReadCtx,
  channelId: string,
): Promise<boolean> {
  const routes = await ctx.db
    .query("discordRoutes")
    .withIndex("by_channel", (q) => q.eq("channelId", channelId))
    .collect();
  return routes.some((route) => route.crosspost);
}

async function crosspostAllowed(
  ctx: ReadCtx,
  entry: Doc<"entries">,
  channelId: string,
): Promise<boolean> {
  return (
    !entry.noCrosspost &&
    !(await isSiteOnly(ctx, entry)) &&
    (await channelAllowsCrosspost(ctx, channelId))
  );
}

async function visibilityRefusal(
  ctx: ReadCtx,
  entry: Doc<"entries">,
  action: OutboxAction,
): Promise<"not_published" | "sponsoring_off" | null> {
  if (TEARDOWN.has(action)) return null;
  if (entry.status !== "published" || entry.mergedInto !== undefined) {
    return "not_published";
  }
  // With status and merge settled above, only the sponsoring rule can still hide the entry.
  return (await isListed(ctx, entry)) ? null : "sponsoring_off";
}

// A malformed id cannot name a `discord.channel:*` switch, so using it would throw and roll back
// the caller (or, with `discord` off, store a row that can never be released).
function isUsableChannel(entry: RoutedEntry, channelId: string): boolean {
  const usable = isValidSwitchKey(`discord.channel:${channelId}`);
  if (!usable) {
    console.warn(
      `Ignoring a malformed Discord channel id for entry ${entry._id}`,
    );
  }
  return usable;
}

async function matchChannel(
  ctx: ReadCtx,
  entry: RoutedEntry,
): Promise<string | null> {
  const override = entry.discordChannelOverride;
  if (override !== undefined) {
    return isUsableChannel(entry, override) ? override : null;
  }
  const entryType =
    entry.type === "szkolenie" && entry.cost === "paid" && !entry.sponsored
      ? "event"
      : entry.type;
  for (const tag of [...entry.tags, undefined]) {
    const routes = await ctx.db
      .query("discordRoutes")
      .withIndex("by_type_tag", (q) =>
        q.eq("entryType", entryType).eq("tag", tag),
      )
      .collect();
    const route = routes.find(({ channelId }) =>
      isUsableChannel(entry, channelId),
    );
    if (route !== undefined) return route.channelId;
  }
  return null;
}

export async function resolveRoute(
  ctx: ReadCtx,
  entry: RoutedEntry,
): Promise<Route | null> {
  const channelId = await matchChannel(ctx, entry);
  if (channelId === null) return null;
  return {
    channelId,
    crosspost: await channelAllowsCrosspost(ctx, channelId),
  };
}

async function readOpenRows(
  ctx: ReadCtx,
  entryId: Id<"entries">,
  action: OutboxAction,
): Promise<Doc<"discordOutbox">[]> {
  const rows: Doc<"discordOutbox">[] = [];
  for (const status of ["pending", "paused"] as const) {
    const inStatus = await ctx.db
      .query("discordOutbox")
      .withIndex("by_entry_action_status", (q) =>
        q.eq("entryId", entryId).eq("action", action).eq("status", status),
      )
      .collect();
    rows.push(...inStatus);
  }
  return rows;
}

// Only a job that has not started is cancelled: cancelling a running delivery would also cancel
// whatever it schedules afterwards.
async function cancelDelivery(
  ctx: MutationCtx,
  { scheduledFunctionId }: Doc<"discordOutbox">,
): Promise<void> {
  if (scheduledFunctionId === undefined) return;
  const job = await ctx.db.system.get(scheduledFunctionId);
  if (job?.state.kind === "pending") {
    await ctx.scheduler.cancel(scheduledFunctionId);
  }
}

export async function skipOutboxRows(
  ctx: MutationCtx,
  {
    entryId,
    actions,
    reason,
  }: {
    entryId: Id<"entries">;
    actions: readonly OutboxAction[];
    reason: SkipReason;
  },
): Promise<number> {
  let count = 0;
  for (const action of new Set(actions)) {
    for (const row of await readOpenRows(ctx, entryId, action)) {
      await cancelDelivery(ctx, row);
      await ctx.db.patch(row._id, { status: "skipped", skipReason: reason });
      count++;
    }
  }
  return count;
}

// A soft-deleted row does not count: a new `create` may replace it.
export async function readMainPost(ctx: ReadCtx, entryId: Id<"entries">) {
  const post = await ctx.db
    .query("discordPosts")
    .withIndex("by_entry_kind", (q) =>
      q.eq("entryId", entryId).eq("kind", "main"),
    )
    .unique();
  return post === null || post.deletedAt !== undefined ? null : post;
}

async function switchesAllow(
  ctx: ReadCtx,
  { channelId, action }: Pick<Doc<"discordOutbox">, "channelId" | "action">,
): Promise<boolean> {
  return (
    (await isEnabled(ctx, "discord")) &&
    (await isEnabled(ctx, `discord.channel:${channelId}`)) &&
    (action !== "crosspost" ||
      (await isEnabled(ctx, `discord.crosspost:${channelId}`)))
  );
}

export type SendCheck =
  | { kind: "send"; entry: Doc<"entries">; post: Doc<"discordPosts"> | null }
  | { kind: "paused" | "refused" };

// The §8.4 group checks again, for `deliver` at send time. A `create` that comes back with a
// `post` is sent as an update of it.
export async function recheckOutboxRow(
  ctx: ReadCtx,
  row: Pick<Doc<"discordOutbox">, "entryId" | "action" | "channelId">,
): Promise<SendCheck> {
  const refused = { kind: "refused" } as const;
  const entry = await ctx.db.get(row.entryId);
  if (entry === null) return refused;
  if ((await visibilityRefusal(ctx, entry, row.action)) !== null) {
    return refused;
  }
  const post = await readMainPost(ctx, row.entryId);
  if (post === null && row.action !== "create") return refused;
  const channelId = post?.channelId ?? row.channelId;
  if (!isValidSwitchKey(`discord.channel:${channelId}`)) return refused;
  if (
    row.action === "crosspost" &&
    !(await crosspostAllowed(ctx, entry, channelId))
  ) {
    return refused;
  }
  return (await switchesAllow(ctx, { channelId, action: row.action }))
    ? { kind: "send", entry, post }
    : { kind: "paused" };
}

function scheduleDelivery(ctx: MutationCtx, outboxId: Id<"discordOutbox">) {
  return ctx.scheduler.runAfter(0, internal.discord.actions.deliver, {
    outboxId,
  });
}

async function releaseIfAllowed(
  ctx: MutationCtx,
  row: Doc<"discordOutbox">,
): Promise<void> {
  // A stored row may carry a malformed channel id; it stays paused instead of throwing.
  if (
    !isValidSwitchKey(`discord.channel:${row.channelId}`) ||
    !(await switchesAllow(ctx, row))
  ) {
    return;
  }
  const scheduledFunctionId = await scheduleDelivery(ctx, row._id);
  await ctx.db.patch(row._id, { status: "pending", scheduledFunctionId });
}

// A release chain may not have reached a paused row yet; without this a backlog "skip" would
// discard the new event with it.
async function coalesceInto(
  ctx: MutationCtx,
  row: Doc<"discordOutbox">,
): Promise<EnqueueResult> {
  if (row.status === "paused") await releaseIfAllowed(ctx, row);
  return { kind: "coalesced", outboxId: row._id };
}

type ScopePage = { key: SwitchKey; page: string | null; limit: number };
type ScopeProgress = { isDone: boolean; page: string; handled: number };

// `key` is one of the `discord*` switch keys. `handled` counts every row read, including the
// non-crosspost rows of the channel that a crosspost key leaves alone.
async function readScopePage(
  ctx: ReadCtx,
  status: "pending" | "paused",
  { key, page, limit }: ScopePage,
): Promise<{ rows: Doc<"discordOutbox">[]; progress: ScopeProgress }> {
  const options = { cursor: page, numItems: limit };
  const outbox = ctx.db.query("discordOutbox");
  const result =
    key === "discord"
      ? await outbox
          .withIndex("by_status_nextAttempt", (q) => q.eq("status", status))
          .paginate(options)
      : await outbox
          .withIndex("by_channel_status", (q) =>
            q
              .eq("channelId", key.slice(key.indexOf(":") + 1))
              .eq("status", status),
          )
          .paginate(options);
  return {
    rows: key.startsWith("discord.crosspost:")
      ? result.page.filter((row) => row.action === "crosspost")
      : result.page,
    progress: {
      isDone: result.isDone,
      page: result.continueCursor,
      handled: result.page.length,
    },
  };
}

export async function pauseInScope(
  ctx: MutationCtx,
  scope: ScopePage,
): Promise<ScopeProgress> {
  const { rows, progress } = await readScopePage(ctx, "pending", scope);
  for (const row of rows) {
    await cancelDelivery(ctx, row);
    await ctx.db.patch(row._id, { status: "paused" });
  }
  return progress;
}

// `chosenAt` is when the mode was chosen: "skip" covers only the backlog that existed then, and
// newer rows are treated as in "send".
export async function releasePaused(
  ctx: MutationCtx,
  {
    mode,
    chosenAt,
    ...scope
  }: ScopePage & {
    mode: Extract<BacklogMode, "send" | "skip">;
    chosenAt: number;
  },
): Promise<ScopeProgress> {
  const { rows, progress } = await readScopePage(ctx, "paused", scope);
  for (const row of rows) {
    // `_creationTime` has a sub-millisecond fraction, `chosenAt` has none.
    const dropped =
      mode === "skip" &&
      !TEARDOWN.has(row.action) &&
      row._creationTime < chosenAt + 1;
    if (dropped) {
      await ctx.db.patch(row._id, {
        status: "skipped",
        skipReason: "backlog_skipped",
      });
    } else {
      await releaseIfAllowed(ctx, row);
    }
  }
  return progress;
}

async function withoutMainPost(
  ctx: MutationCtx,
  entryId: Id<"entries">,
  action: Exclude<OutboxAction, "create">,
): Promise<EnqueueResult> {
  switch (action) {
    case "update": {
      const [create] = await readOpenRows(ctx, entryId, "create");
      return create === undefined
        ? skipped("no_post")
        : coalesceInto(ctx, create);
    }
    case "unpin":
      await skipOutboxRows(ctx, {
        entryId,
        actions: ["pin"],
        reason: "cancelled_by_teardown",
      });
      return skipped("no_post");
    case "archive":
    case "delete": {
      const cancelled = await skipOutboxRows(ctx, {
        entryId,
        actions: ["create"],
        reason: "cancelled_by_teardown",
      });
      return skipped(cancelled > 0 ? "cancelled_create" : "no_post");
    }
    case "pin":
    case "crosspost":
    case "remind":
      return skipped("no_post");
  }
}

async function addToOutbox(
  ctx: MutationCtx,
  {
    entry,
    action,
    channelId,
    suppressNotifications,
  }: {
    entry: Doc<"entries">;
    action: OutboxAction;
    channelId: string;
    suppressNotifications?: boolean;
  },
): Promise<EnqueueResult> {
  if (
    action === "crosspost" &&
    (!(await crosspostAllowed(ctx, entry, channelId)) ||
      !(await isEnabled(ctx, `discord.crosspost:${channelId}`)))
  ) {
    return skipped("no_crosspost");
  }

  const [open] = await readOpenRows(ctx, entry._id, action);
  if (open !== undefined) return coalesceInto(ctx, open);

  const on = await switchesAllow(ctx, { channelId, action });
  const outboxId = await ctx.db.insert("discordOutbox", {
    entryId: entry._id,
    action,
    channelId,
    status: on ? "pending" : "paused",
    nonce: randomAlphanumeric(NONCE_LENGTH),
    attempts: 0,
    suppressNotifications,
  });
  if (!on) return { kind: "paused", outboxId };

  const scheduledFunctionId = await scheduleDelivery(ctx, outboxId);
  await ctx.db.patch(outboxId, { scheduledFunctionId });
  return { kind: "queued", outboxId };
}

export async function enqueueDiscord(
  ctx: MutationCtx,
  {
    entryId,
    action: requested,
    suppressNotifications,
  }: {
    entryId: Id<"entries">;
    action: OutboxAction;
    suppressNotifications?: boolean;
  },
): Promise<EnqueueResult> {
  const entry = await ctx.db.get(entryId);
  if (entry === null) appError("not_found", "entry not found");

  const refusal = await visibilityRefusal(ctx, entry, requested);
  if (refusal !== null) return skipped(refusal);

  const post = await readMainPost(ctx, entryId);
  const action = requested === "create" && post !== null ? "update" : requested;
  const add = (channelId: string) =>
    addToOutbox(ctx, { entry, action, channelId, suppressNotifications });

  let result: EnqueueResult;
  if (action === "create") {
    const route = await resolveRoute(ctx, entry);
    result = route === null ? skipped("no_route") : await add(route.channelId);
  } else if (post === null) {
    result = await withoutMainPost(ctx, entryId, action);
  } else {
    result = await add(post.channelId);
  }

  if (action === "delete") {
    await skipOutboxRows(ctx, {
      entryId,
      actions: SUPERSEDED_BY_DELETE,
      reason: "superseded_by_delete",
    });
  }
  return result;
}
