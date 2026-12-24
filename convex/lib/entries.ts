import type { WithoutSystemFields } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { enqueueDiscord, skipOutboxRows } from "./discordOutbox";
import {
  entryStatusValidator,
  type ArchiveReason,
  type EntryStatus,
  type WithdrawReason,
} from "./enums";
import { appError } from "./errors";
import { assertEnabled } from "./switches";

type ReadCtx = Pick<QueryCtx, "db">;

type EntryFields = WithoutSystemFields<Doc<"entries">>;

type DerivedField =
  | "slug"
  | "status"
  | "publishedAt"
  | "archiveReason"
  | "withdrawReason"
  | "featuredUntil"
  | "attributionSourceKeys"
  | "noCrosspost"
  | "mergedInto"
  | "searchText"
  | "sortAt"
  | "updatedAt";

type DefaultedField = "sponsored" | "discordPing" | "tags";

export type NewEntry = Omit<EntryFields, DerivedField | DefaultedField> &
  Partial<Pick<EntryFields, DefaultedField>>;

const CALLER_FIELDS = {
  type: true,
  title: true,
  summary: true,
  body: true,
  organizer: true,
  location: true,
  isOnline: true,
  url: true,
  tags: true,
  stages: true,
  amountText: true,
  amountMaxPln: true,
  cost: true,
  startsAt: true,
  endsAt: true,
  deadline: true,
  sponsored: true,
  sourceKey: true,
  sourceRef: true,
  rawItemId: true,
  programId: true,
  discordChannelOverride: true,
  discordPing: true,
  createdBy: true,
} as const satisfies Record<keyof NewEntry, true>;

// NewEntry only blocks lifecycle fields on object literals; a wider object passed through a
// variable would otherwise smuggle e.g. featuredUntil or mergedInto onto a pending row.
function pickCallerFields(entry: NewEntry): NewEntry {
  const picked: Record<string, unknown> = {};
  for (const key of Object.keys(CALLER_FIELDS)) {
    const value = (entry as Record<string, unknown>)[key];
    if (value !== undefined) picked[key] = value;
  }
  return picked as NewEntry;
}

type ProvenanceField = "sourceKey" | "sourceRef" | "rawItemId" | "createdBy";

export type EntryPatch = Partial<
  Pick<
    EntryFields,
    | Exclude<keyof NewEntry, ProvenanceField>
    | "slug"
    | "noCrosspost"
    | "attributionSourceKeys"
  >
>;

const PATCHABLE_FIELDS = {
  slug: true,
  type: true,
  title: true,
  summary: true,
  body: true,
  organizer: true,
  location: true,
  isOnline: true,
  url: true,
  tags: true,
  stages: true,
  amountText: true,
  amountMaxPln: true,
  cost: true,
  startsAt: true,
  endsAt: true,
  deadline: true,
  sponsored: true,
  programId: true,
  discordChannelOverride: true,
  discordPing: true,
  noCrosspost: true,
  attributionSourceKeys: true,
} as const satisfies Record<keyof EntryPatch, true>;

// For these an explicit `undefined` means "not provided"; on any other field it clears the value.
const REQUIRED_PATCH_FIELDS: ReadonlySet<string> = new Set([
  "slug",
  "type",
  "title",
  "summary",
  "tags",
  "sponsored",
  "discordPing",
  "noCrosspost",
  "attributionSourceKeys",
] satisfies (keyof EntryPatch)[]);

// What a Discord message is built from. The channel override and ping affect only a `create` (D27).
const RENDERED_FIELDS = [
  "type",
  "title",
  "summary",
  "body",
  "organizer",
  "location",
  "isOnline",
  "url",
  "tags",
  "stages",
  "amountText",
  "amountMaxPln",
  "cost",
  "startsAt",
  "endsAt",
  "deadline",
  "sponsored",
  "programId",
  "attributionSourceKeys",
] as const satisfies readonly (keyof EntryPatch)[];

const TERMINAL: readonly EntryStatus[] = ["rejected", "withdrawn"];
const NON_TERMINAL = entryStatusValidator.members
  .map((member) => member.value)
  .filter((status) => !TERMINAL.includes(status));

const SLUG_MAX_LENGTH = 60;
const SLUG_FALLBACK = "wpis";
const SLUG_MAX_NUMBERED = 21;
const SLUG_RANDOM_LENGTH = 6;
const SLUG_RANDOM_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

// Letters without a Unicode decomposition, so NFD alone leaves them unfolded.
const UNDECOMPOSABLE: Record<string, string> = {
  ł: "l",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
};

function foldDiacritics(lowerCased: string): string {
  return lowerCased
    .replace(/[łßæœø]/g, (letter) => UNDECOMPOSABLE[letter] ?? letter)
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function slugify(title: string): string {
  return foldDiacritics(title.toLowerCase())
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function slugCandidate(base: string, suffix: string): string {
  const stem = base
    .slice(0, SLUG_MAX_LENGTH - suffix.length)
    .replace(/-+$/, "");
  return stem + suffix;
}

function randomSlugSuffix(): string {
  let suffix = "-";
  for (let i = 0; i < SLUG_RANDOM_LENGTH; i++) {
    suffix +=
      SLUG_RANDOM_ALPHABET[
        Math.floor(Math.random() * SLUG_RANDOM_ALPHABET.length)
      ];
  }
  return suffix;
}

async function isSlugFree(ctx: ReadCtx, slug: string): Promise<boolean> {
  const taken = await ctx.db
    .query("entries")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .first();
  return taken === null;
}

export async function uniqueSlug(ctx: ReadCtx, title: string): Promise<string> {
  const base = slugify(title) || SLUG_FALLBACK;
  for (let n = 1; n <= SLUG_MAX_NUMBERED; n++) {
    const slug = slugCandidate(base, n === 1 ? "" : `-${n}`);
    if (await isSlugFree(ctx, slug)) return slug;
  }
  const slug = slugCandidate(base, randomSlugSuffix());
  if (await isSlugFree(ctx, slug)) return slug;
  appError("conflict", `No free slug for "${base}"`);
}

function normalizeTags(tags: readonly string[]): string[] {
  const normalized = tags
    .map((tag) => tag.trim().toLocaleLowerCase("pl"))
    .filter((tag) => tag !== "");
  return [...new Set(normalized)];
}

function buildSearchText(
  entry: Pick<EntryFields, "title" | "summary" | "organizer" | "tags">,
): string {
  const text = [entry.title, entry.summary, entry.organizer, ...entry.tags]
    .filter((part) => part !== undefined && part !== "")
    .join(" ")
    .toLowerCase();
  const folded = foldDiacritics(text);
  return folded === text ? text : `${text} ${folded}`;
}

// D33
function sortAtOf(
  entry: Pick<EntryFields, "deadline" | "startsAt" | "publishedAt">,
  createdAt: number,
): number {
  return entry.deadline ?? entry.startsAt ?? entry.publishedAt ?? createdAt;
}

function readSource(ctx: ReadCtx, key: string) {
  return ctx.db
    .query("sources")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}

export async function insertEntry(
  ctx: MutationCtx,
  newEntry: NewEntry,
): Promise<Id<"entries">> {
  const entry = pickCallerFields(newEntry);
  const source = await readSource(ctx, entry.sourceKey);
  if (source === null)
    appError("invalid", `Unknown source "${entry.sourceKey}"`);

  const sponsored = entry.sponsored ?? false;
  if (sponsored) await assertEnabled(ctx, "sponsoring");

  const tags = normalizeTags(entry.tags ?? []);
  const now = Date.now();
  return ctx.db.insert("entries", {
    ...entry,
    slug: await uniqueSlug(ctx, entry.title),
    status: "pending",
    tags,
    sponsored,
    discordPing: entry.discordPing ?? false,
    attributionSourceKeys: source.attribution === undefined ? [] : [source.key],
    noCrosspost: source.noCrosspost,
    searchText: buildSearchText({ ...entry, tags }),
    sortAt: sortAtOf(entry, now),
    updatedAt: now,
  });
}

async function requireEntry(
  ctx: ReadCtx,
  id: Id<"entries">,
  allowed: readonly EntryStatus[],
): Promise<Doc<"entries">> {
  const entry = await ctx.db.get(id);
  if (entry === null) appError("not_found", "entry not found");
  if (!allowed.includes(entry.status))
    appError("conflict", `Not allowed for a ${entry.status} entry`);
  return entry;
}

function pickPatchFields(patch: EntryPatch): EntryPatch {
  const picked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(PATCHABLE_FIELDS, key))
      appError("invalid", `"${key}" cannot be patched`);
    if (value === undefined && REQUIRED_PATCH_FIELDS.has(key)) continue;
    picked[key] = value;
  }
  return picked;
}

async function assertSlugChange(
  ctx: ReadCtx,
  entry: Doc<"entries">,
  slug: string,
): Promise<void> {
  if (slug === entry.slug) return;
  if (entry.publishedAt !== undefined)
    appError("invalid", "The slug is immutable after publication");
  if (slug === "" || slug.length > SLUG_MAX_LENGTH || slug !== slugify(slug))
    appError("invalid", `Malformed slug "${slug}"`);
  if (!(await isSlugFree(ctx, slug)))
    appError("conflict", `Slug "${slug}" is taken`);
}

// §4.2: attribution never shrinks, and `noCrosspost` stays true while a contributing source has it.
async function resolveSourceFlags(
  ctx: ReadCtx,
  entry: Doc<"entries">,
  patch: EntryPatch,
) {
  const current = entry.attributionSourceKeys;
  const requested = patch.attributionSourceKeys;
  if (
    requested !== undefined &&
    !current.every((key) => requested.includes(key))
  ) {
    appError("invalid", "attributionSourceKeys cannot shrink");
  }
  const attributionSourceKeys = [
    ...new Set([...current, ...(requested ?? [])]),
  ];

  let blocked = false;
  for (const key of new Set([entry.sourceKey, ...attributionSourceKeys])) {
    const source = await readSource(ctx, key);
    const isAdded = key !== entry.sourceKey && !current.includes(key);
    if (source === null && isAdded)
      appError("invalid", `Unknown source "${key}"`);
    if (source?.noCrosspost) blocked = true;
  }
  if (blocked && patch.noCrosspost === false)
    appError("invalid", "A contributing source forbids crossposting");

  return {
    attributionSourceKeys,
    noCrosspost: blocked || (patch.noCrosspost ?? entry.noCrosspost),
  };
}

export async function patchEntry(
  ctx: MutationCtx,
  id: Id<"entries">,
  patch: EntryPatch,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- §10.1 signature; no column records the moderator
  _options: { by: Id<"users"> },
): Promise<void> {
  const entry = await requireEntry(ctx, id, NON_TERMINAL);
  const picked = pickPatchFields(patch);
  if (picked.slug !== undefined) {
    await assertSlugChange(ctx, entry, picked.slug);
  }
  if (picked.sponsored) await assertEnabled(ctx, "sponsoring");

  const changes: EntryPatch = {
    ...picked,
    ...(picked.tags === undefined ? {} : { tags: normalizeTags(picked.tags) }),
    ...(await resolveSourceFlags(ctx, entry, picked)),
  };
  const next = { ...entry, ...changes };
  await ctx.db.patch(id, {
    ...changes,
    searchText: buildSearchText(next),
    sortAt: sortAtOf(next, entry._creationTime),
    updatedAt: Date.now(),
  });

  const rendersDifferently = RENDERED_FIELDS.some(
    (field) => JSON.stringify(entry[field]) !== JSON.stringify(next[field]),
  );
  if (entry.status === "published" && rendersDifferently) {
    await enqueueDiscord(ctx, { entryId: id, action: "update" });
  }
}

async function hasPinnedMainPost(
  ctx: ReadCtx,
  entryId: Id<"entries">,
): Promise<boolean> {
  const post = await ctx.db
    .query("discordPosts")
    .withIndex("by_entry_kind", (q) =>
      q.eq("entryId", entryId).eq("kind", "main"),
    )
    .unique();
  return post !== null && post.deletedAt === undefined && post.pinned;
}

export async function publishEntry(
  ctx: MutationCtx,
  id: Id<"entries">,
  { discordPing }: { by: Id<"users">; discordPing?: boolean },
): Promise<void> {
  const entry = await requireEntry(ctx, id, ["pending", "archived"]);
  const now = Date.now();
  const publishedAt = entry.publishedAt ?? now;
  await ctx.db.patch(id, {
    status: "published",
    publishedAt,
    archiveReason: undefined,
    discordPing: discordPing ?? entry.discordPing,
    sortAt: sortAtOf({ ...entry, publishedAt }, entry._creationTime),
    updatedAt: now,
  });

  await enqueueDiscord(ctx, { entryId: id, action: "create" });
  if (entry.status !== "archived") return;
  const cancelled = await skipOutboxRows(ctx, {
    entryId: id,
    actions: ["archive"],
    reason: "cancelled_by_restore",
  });
  if (cancelled > 0 || (await hasPinnedMainPost(ctx, id))) {
    await enqueueDiscord(ctx, { entryId: id, action: "unpin" });
  }
}

export async function rejectEntry(
  ctx: MutationCtx,
  id: Id<"entries">,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- §10.1 signature; no column records the moderator
  _options: { by: Id<"users"> },
): Promise<void> {
  await requireEntry(ctx, id, ["pending"]);
  await ctx.db.patch(id, { status: "rejected", updatedAt: Date.now() });
}

export async function setFeatured(
  ctx: MutationCtx,
  id: Id<"entries">,
  until: number | null,
): Promise<void> {
  await requireEntry(ctx, id, ["published"]);
  const now = Date.now();
  // Written as a negation so that NaN is refused too.
  if (until !== null && !(until > now))
    appError("invalid", "featuredUntil must be in the future");
  await ctx.db.patch(id, {
    featuredUntil: until ?? undefined,
    updatedAt: now,
  });
  await enqueueDiscord(ctx, {
    entryId: id,
    action: until === null ? "unpin" : "pin",
  });
}

export async function archiveEntry(
  ctx: MutationCtx,
  id: Id<"entries">,
  reason: ArchiveReason,
): Promise<void> {
  await requireEntry(ctx, id, ["published"]);
  await ctx.db.patch(id, {
    status: "archived",
    archiveReason: reason,
    featuredUntil: undefined,
    updatedAt: Date.now(),
  });
  await enqueueDiscord(ctx, { entryId: id, action: "archive" });
}

export async function withdrawEntry(
  ctx: MutationCtx,
  id: Id<"entries">,
  reason: WithdrawReason,
): Promise<void> {
  await requireEntry(ctx, id, ["published", "archived"]);
  await ctx.db.patch(id, {
    status: "withdrawn",
    withdrawReason: reason,
    archiveReason: undefined,
    featuredUntil: undefined,
    updatedAt: Date.now(),
  });
  await enqueueDiscord(ctx, { entryId: id, action: "delete" });
}

export async function mergeEntry(
  ctx: MutationCtx,
  dupId: Id<"entries">,
  targetId: Id<"entries">,
  { by }: { by: Id<"users"> },
): Promise<void> {
  if (dupId === targetId)
    appError("conflict", "An entry cannot be merged into itself");
  const dup = await requireEntry(ctx, dupId, NON_TERMINAL);
  const target = await requireEntry(ctx, targetId, NON_TERMINAL);
  if (dup.mergedInto !== undefined || target.mergedInto !== undefined)
    appError("conflict", "Merged entries cannot be merged again");

  // A `newsSiteOnly` source without attribution must still reach the target (D22).
  const dupSource = await readSource(ctx, dup.sourceKey);
  const keepsDupSource =
    dupSource?.attribution !== undefined || dupSource?.newsSiteOnly === true;

  await ctx.db.patch(dupId, { mergedInto: targetId });
  if (dup.status === "pending") await rejectEntry(ctx, dupId, { by });
  else await withdrawEntry(ctx, dupId, "duplicate");

  await ctx.db.patch(targetId, {
    attributionSourceKeys: [
      ...new Set([
        ...target.attributionSourceKeys,
        ...dup.attributionSourceKeys,
        ...(keepsDupSource ? [dup.sourceKey] : []),
      ]),
    ],
    noCrosspost: target.noCrosspost || dup.noCrosspost,
    updatedAt: Date.now(),
  });
  if (target.status === "published") {
    await enqueueDiscord(ctx, { entryId: targetId, action: "update" });
  }
}
