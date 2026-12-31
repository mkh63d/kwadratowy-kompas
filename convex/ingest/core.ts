import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { EXTRACT_SPACING_MS } from "../extraction/pacing";
import { appError } from "../lib/errors";
import { transitionRawItem } from "../lib/rawItems";
import { getSourceByKey } from "../lib/sources";
import { assertEnabled, isEnabled } from "../lib/switches";
import { IngestRequest } from "./contract";

export type IngestItem = {
  externalId: string;
  text: string;
  postedAt?: number;
  url?: string;
};

export type IngestResult = {
  externalId: string;
  status: "created" | "duplicate";
  rawItemId?: Id<"rawItems">;
};

const IngestItemSchema = IngestRequest.shape.items.element;

export async function contentHashOf(text: string): Promise<string> {
  const normalised = text
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(normalised),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function ingestRaw(
  ctx: MutationCtx,
  {
    sourceKey,
    items,
    submittedBy,
  }: { sourceKey: string; items: IngestItem[]; submittedBy?: Id<"users"> },
): Promise<IngestResult[]> {
  const source = await getSourceByKey(ctx, sourceKey);
  if (source === null) appError("not_found", "Unknown source");

  await assertEnabled(ctx, `ingest.source:${sourceKey}`);
  if (source.kind === "scraper") {
    await assertEnabled(ctx, "scraping");
    await assertEnabled(ctx, `scraping.source:${sourceKey}`);
  }

  items.forEach((item, index) => {
    if (!IngestItemSchema.safeParse(item).success) {
      appError("invalid", `item ${index} is not a valid ingest item`);
    }
  });

  const results: IngestResult[] = [];
  for (const { externalId, text, postedAt, url } of items) {
    const existing = await ctx.db
      .query("rawItems")
      .withIndex("by_source_externalId", (q) =>
        q.eq("sourceKey", sourceKey).eq("externalId", externalId),
      )
      .first();
    if (existing !== null) {
      results.push({ externalId, status: "duplicate" });
      continue;
    }
    const rawItemId = await transitionRawItem(ctx, null, "waiting_ai", {
      item: {
        sourceKey,
        externalId,
        text,
        ...(url === undefined ? {} : { url }),
        ...(postedAt === undefined ? {} : { postedAt }),
        ...(submittedBy === undefined ? {} : { submittedBy }),
        receivedAt: Date.now(),
        contentHash: await contentHashOf(text),
      },
    });
    results.push({ externalId, status: "created", rawItemId });
  }

  if (await isEnabled(ctx, "ai")) {
    const created = results.flatMap(({ rawItemId }) => rawItemId ?? []);
    for (const [index, rawItemId] of created.entries()) {
      await ctx.scheduler.runAfter(
        index * EXTRACT_SPACING_MS,
        internal.extraction.mutations.start,
        { rawItemId },
      );
    }
  }
  return results;
}
