import {
  paginationOptsValidator,
  paginationResultValidator,
  type PaginationOptions,
} from "convex/server";
import { v } from "convex/values";
import { z } from "zod";
import type { Id } from "../_generated/dataModel";
import { internalQuery, type QueryCtx } from "../_generated/server";
import { sourceKindValidator } from "../lib/enums";
import { appError } from "../lib/errors";
import { adminQuery, publicQuery } from "../lib/functions";
import {
  backlogCount,
  backlogScopeOf,
  isEnabled,
  isValidSwitchKey,
  SWITCH_DEFAULTS,
  SWITCH_PATTERNS,
  type SwitchKey,
} from "../lib/switches";
import { switchesTables } from "./tables";

// Convex provides process.env, but convex/tsconfig.json loads no Node types.
declare const process: { env: Record<string, string | undefined> };

const MAX_PAGE_SIZE = 50;
const MAX_ROWS_READ = 200;

// A copy of the private `BACKLOG_LIMITS` in `lib/switches.ts`.
const BACKLOG_CAPS: Record<
  NonNullable<ReturnType<typeof backlogScopeOf>>,
  number
> = { ai: 200, discord: 1000 };

const patterns = Object.keys(
  SWITCH_PATTERNS,
) as (keyof typeof SWITCH_PATTERNS)[];
const SOURCE_PATTERNS = patterns.filter((name) => name.endsWith(".source"));
const CHANNEL_PATTERNS = patterns.filter((name) => name.startsWith("discord."));

const costPerItemSchema = z
  .string()
  .trim()
  .min(1)
  .transform(Number)
  .pipe(z.number().nonnegative());

function requireSwitchKey(key: string): SwitchKey {
  if (!isValidSwitchKey(key))
    appError("invalid", `Unknown switch key "${key}"`);
  return key;
}

async function emailOf(ctx: QueryCtx, userId: Id<"users"> | undefined) {
  if (userId === undefined) return undefined;
  return (await ctx.db.get(userId))?.email;
}

// Keys built from a source or channel id that no switch accepts are left out, so that one bad
// row does not fail the whole answer.
async function listedSwitchKeys(
  ctx: QueryCtx,
  sourceKeys: string[],
): Promise<SwitchKey[]> {
  const routes = await ctx.db
    .query("discordRoutes")
    .withIndex("by_channel")
    .collect();
  const channelIds = [...new Set(routes.map((route) => route.channelId))];
  return [
    ...Object.keys(SWITCH_DEFAULTS),
    ...sourceKeys.flatMap((id) =>
      SOURCE_PATTERNS.map((pattern) => `${pattern}:${id}`),
    ),
    ...channelIds.flatMap((id) =>
      CHANNEL_PATTERNS.map((pattern) => `${pattern}:${id}`),
    ),
  ].filter(isValidSwitchKey);
}

function estimatedCostOf(count: number): number | undefined {
  const perItem = costPerItemSchema.safeParse(process.env.AI_COST_PER_ITEM_USD);
  return perItem.success ? count * perItem.data : undefined;
}

function historyPageOptions(options: PaginationOptions) {
  const numItems = Math.floor(options.numItems) || 1;
  return {
    ...options,
    numItems: Math.min(Math.max(numItems, 1), MAX_PAGE_SIZE),
    maximumRowsRead: MAX_ROWS_READ,
  };
}

const switchRow = v.object({
  key: v.string(),
  enabled: v.boolean(),
  updatedAt: v.optional(v.number()),
  byEmail: v.optional(v.string()),
});

const sourceRow = v.object({
  key: v.string(),
  name: v.string(),
  kind: sourceKindValidator,
  lastRunAt: v.optional(v.number()),
  lastOkAt: v.optional(v.number()),
  lastItemCount: v.optional(v.number()),
  lastError: v.optional(v.string()),
});

const historyRow = v.object({
  key: v.string(),
  from: v.boolean(),
  to: v.boolean(),
  at: v.number(),
  byEmail: v.optional(v.string()),
  reason: v.optional(v.string()),
  backlog: switchesTables.switchLog.validator.fields.backlog,
  backlogCount: v.optional(v.number()),
});

export const get = internalQuery({
  args: { key: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { key }) => isEnabled(ctx, requireSwitchKey(key)),
});

export const publicState = publicQuery({
  args: {},
  returns: v.object({
    registration: v.boolean(),
    submitForm: v.boolean(),
    mcp: v.boolean(),
    sponsoring: v.boolean(),
  }),
  handler: async (ctx) => ({
    registration: await isEnabled(ctx, "registration"),
    submitForm: await isEnabled(ctx, "submitForm"),
    mcp: await isEnabled(ctx, "mcp"),
    sponsoring: await isEnabled(ctx, "sponsoring"),
  }),
});

export const adminState = adminQuery({
  args: {},
  returns: v.object({
    switches: v.array(switchRow),
    sources: v.array(sourceRow),
  }),
  handler: async (ctx) => {
    const sources = await ctx.db.query("sources").withIndex("by_key").collect();
    const keys = await listedSwitchKeys(
      ctx,
      sources.map((source) => source.key),
    );
    const stored = await ctx.db.query("switches").collect();
    const rowByKey = new Map(stored.map((row) => [row.key, row]));
    const switches = await Promise.all(
      keys.map(async (key) => {
        const row = rowByKey.get(key);
        return {
          key,
          enabled: await isEnabled(ctx, key),
          updatedAt: row?.updatedAt,
          byEmail: await emailOf(ctx, row?.updatedBy),
        };
      }),
    );
    return {
      switches,
      // Field by field: a source row also holds the ingest token.
      sources: sources.map((source) => ({
        key: source.key,
        name: source.name,
        kind: source.kind,
        lastRunAt: source.lastRunAt,
        lastOkAt: source.lastOkAt,
        lastItemCount: source.lastItemCount,
        lastError: source.lastError,
      })),
    };
  },
});

export const backlog = adminQuery({
  args: { key: v.string() },
  returns: v.object({
    count: v.number(),
    capped: v.boolean(),
    estimatedCostUsd: v.optional(v.number()),
  }),
  handler: async (ctx, { key }) => {
    const validKey = requireSwitchKey(key);
    const scope = backlogScopeOf(validKey);
    const count = await backlogCount(ctx, validKey);
    return {
      count,
      // "The cap or more"; for `discord.crosspost:<id>` it means the read budget is spent.
      capped: scope !== null && count >= BACKLOG_CAPS[scope],
      estimatedCostUsd: validKey === "ai" ? estimatedCostOf(count) : undefined,
    };
  },
});

export const history = adminQuery({
  args: {
    key: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(historyRow),
  handler: async (ctx, { key, paginationOpts }) => {
    const validKey = key === undefined ? undefined : requireSwitchKey(key);
    const log = ctx.db.query("switchLog");
    const rows =
      validKey === undefined
        ? log.withIndex("by_at")
        : log.withIndex("by_key_at", (q) => q.eq("key", validKey));
    const result = await rows
      .order("desc")
      .paginate(historyPageOptions(paginationOpts));
    const page = await Promise.all(
      result.page.map(async (row) => ({
        key: row.key,
        from: row.from,
        to: row.to,
        at: row.at,
        byEmail: await emailOf(ctx, row.by),
        reason: row.reason,
        backlog: row.backlog,
        backlogCount: row.backlogCount,
      })),
    );
    return { ...result, page };
  },
});
