import type { WithoutSystemFields } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { DiscardReason, RawItemState } from "./enums";
import { appError } from "./errors";

export const IRRELEVANT_DISCARD_MIN_CONFIDENCE = 0.7;

// `ai/config.ts` caps a call at 4 × 120 s plus short waits, about 8 minutes: raising those caps
// means raising this one.
export const CLAIM_TTL_MS = 10 * 60 * 1000;

type RawItemFields = WithoutSystemFields<Doc<"rawItems">>;
type Extraction = NonNullable<RawItemFields["extraction"]>;
type Suggestion = NonNullable<RawItemFields["suggestion"]>;
type NewRawItem = Omit<
  RawItemFields,
  | "state"
  | "discardReason"
  | "extraction"
  | "suggestion"
  | "entryId"
  | "extractionStartedAt"
>;

type Analysis =
  | { extraction?: Extraction; suggestion?: undefined }
  | {
      extraction: Extract<Extraction, { ok: true }>;
      suggestion: Suggestion;
    };

type TransitionExtra = {
  item?: NewRawItem;
  entryId?: Id<"entries">;
  discardReason?: DiscardReason;
} & Analysis;

type From = RawItemState | "insert";

const ITEM_FIELDS = {
  sourceKey: true,
  externalId: true,
  text: true,
  url: true,
  postedAt: true,
  receivedAt: true,
  contentHash: true,
  submittedBy: true,
} as const satisfies Record<keyof NewRawItem, true>;

function onlyKeys(
  extra: TransitionExtra,
  allowed: (keyof TransitionExtra)[],
): boolean {
  return Object.entries(extra).every(
    ([key, value]) =>
      value === undefined || allowed.includes(key as keyof TransitionExtra),
  );
}

function isConfidentlyIrrelevant(extraction: Extraction): boolean {
  return (
    extraction.ok &&
    !extraction.relevant &&
    extraction.confidence >= IRRELEVANT_DISCARD_MIN_CONFIDENCE
  );
}

const ALLOWED: Partial<
  Record<`${From}>${RawItemState}`, (extra: TransitionExtra) => boolean>
> = {
  "insert>waiting_ai": (e) => onlyKeys(e, ["item"]) && e.item !== undefined,
  "insert>discarded": (e) =>
    onlyKeys(e, ["item", "discardReason"]) &&
    e.item !== undefined &&
    e.discardReason === "prefilter",
  "waiting_ai>discarded": (e) =>
    onlyKeys(e, ["discardReason", "extraction"]) &&
    e.discardReason === "irrelevant" &&
    e.extraction !== undefined &&
    isConfidentlyIrrelevant(e.extraction),
  "waiting_ai>manual": (e) =>
    onlyKeys(e, ["extraction", "suggestion"]) &&
    (e.suggestion === undefined || e.extraction?.ok === true),
  "manual>waiting_ai": (e) => onlyKeys(e, []),
  "manual>processed": (e) =>
    onlyKeys(e, ["entryId"]) && e.entryId !== undefined,
  "manual>discarded": (e) =>
    onlyKeys(e, ["discardReason"]) && e.discardReason === "dismissed",
  "discarded>manual": (e) => onlyKeys(e, []),
};

function pickItemFields(item: NewRawItem): NewRawItem {
  const picked: Record<string, unknown> = {};
  for (const field of Object.keys(ITEM_FIELDS)) {
    if (field in item) picked[field] = item[field as keyof NewRawItem];
  }
  return picked as NewRawItem;
}

// Patching a field with `undefined` removes it.
const CLEARED_RUN = {
  extraction: undefined,
  suggestion: undefined,
  extractionStartedAt: undefined,
};

function runResult({ extraction, suggestion }: TransitionExtra) {
  return {
    ...(extraction === undefined ? {} : { extraction }),
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

// `id: null` is the insert row of §10.5: the new item comes in `extra.item`.
export async function transitionRawItem(
  ctx: MutationCtx,
  id: Id<"rawItems"> | null,
  to: RawItemState,
  extra: TransitionExtra = {},
): Promise<Id<"rawItems">> {
  const current = id === null ? null : await ctx.db.get(id);
  if (id !== null && current === null)
    appError("not_found", "raw item not found");
  const from: From = current?.state ?? "insert";

  const extraIsValid = ALLOWED[`${from}>${to}`];
  if (extraIsValid === undefined)
    appError("conflict", `raw item cannot go from ${from} to ${to}`);
  if (!extraIsValid(extra))
    appError("invalid", `invalid extra for raw item ${from} → ${to}`);
  if (
    extra.entryId !== undefined &&
    (await ctx.db.get(extra.entryId)) === null
  ) {
    appError("invalid", "entry not found");
  }

  const transitionFields = {
    state: to,
    discardReason: to === "discarded" ? extra.discardReason : undefined,
    entryId: to === "processed" ? extra.entryId : undefined,
  };

  if (id === null) {
    return ctx.db.insert("rawItems", {
      ...pickItemFields(extra.item!),
      ...transitionFields,
    });
  }
  await ctx.db.patch(id, {
    ...transitionFields,
    ...(to === "waiting_ai" ? CLEARED_RUN : runResult(extra)),
  });
  return id;
}

export function hasLiveClaim(
  item: Pick<Doc<"rawItems">, "extractionStartedAt">,
  now: number,
): boolean {
  const { extractionStartedAt } = item;
  return (
    extractionStartedAt !== undefined &&
    now - extractionStartedAt < CLAIM_TTL_MS
  );
}

// Call before a model call: `false` means the item is gone, decided or already being extracted.
export async function claimRawItem(
  ctx: MutationCtx,
  id: Id<"rawItems">,
): Promise<boolean> {
  const item = await ctx.db.get(id);
  if (item?.state !== "waiting_ai") return false;
  const now = Date.now();
  if (hasLiveClaim(item, now)) return false;
  await ctx.db.patch(id, { extractionStartedAt: now });
  return true;
}
