# Public list and moderation panel (plan items 3.1 and 3.2)

Status: accepted 2026-12-28.

Builds on [foundation.md](foundation.md); "F §x" below means that file. Names from F §14 are reused as
they are. Names that are new here are marked **new** and land in a contract PR first.

**Goal:** a moderator signs in, adds an entry by hand, publishes it, and it appears on the public
site, with AI still switched off. This works after PR F3 (milestone M1, §11). The rest of 3.1 and 3.2
follows in the same release.

---

## 1. Scope

### In scope

| Area       | What                                                                                                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public     | Home page with opportunities, a type filter and search; entry page `/w/:slug`; news page `/newsy`; featured section; RSS `/feed.xml`; iCal subscription `/events.ics` |
| Moderation | Queue of raw items, also while AI is off; create, edit, publish, reject, archive, restore, withdraw, feature, merge, mark as sponsored; history of who did what       |
| Admin      | Switches with history and backlog choice; source status (read-only); accounts: list, change role, end sessions                                                        |
| Account    | Sign in, sign out, password reset, e-mail code, sign-up while `registration` is on                                                                                    |
| Upkeep     | Real `archivePastDeadline` and `expireFeatured`                                                                                                                       |

### Out of scope

- Month-grid calendar. Filters by stage, tag or date in the UI; `list` supports them for later use.
- Discord delivery, its routes, the "ponów" button, channel override and ping fields (3.3).
- AI extraction (3.4), the public submission form (3.4), MCP (3.5), programs (3.6), link previews and
  sitemap (3.7), sponsor pages (6.1).
- Opening registration to the public. Everything F §9 lists under "Before registration opens" stays
  a precondition for that and is not built here.
- Editing a source's name, attribution or token in the UI (CLI stays).

### Constraints

- Every merge to `main` deploys production, so each PR must be safe to be live on its own.
- On production `ai` and `registration` stay off. No task turns them on.
- `convex/` schema changes are additive only. Changes under `convex/` never run in parallel.
- Entry status only through F §10.1 helpers, raw-item state only through `transitionRawItem`, public
  output only through `toPublicEntry`, public functions only through the F §5.1 wrappers.
- No new dependencies (§9). Tests need no network.

### Decisions made with the product owner

| #   | Decision                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------- |
| P1  | All of 3.1 and 3.2 is one release, delivered in PRs ordered so that the goal works first.                             |
| P2  | Home shows opportunities with one filter, type. News live on `/newsy`.                                                |
| P3  | The owner and 1–3 more people moderate at the start.                                                                  |
| P4  | Opportunities without any date are visible on the list.                                                               |
| P5  | Events are archived after they end, not when sign-up closes. Between the two, they carry the note "Zapisy zamknięte". |
| P6  | A separate table records who moderated what and when.                                                                 |
| P7  | The calendar is an iCal subscription only.                                                                            |

P4 and P5 replace the two "Open product decision before 3.1" items in F §12.

### Assumptions

1. **Two families of entries.** `event`, `szkolenie`, `hackathon` are _events_: their life ends when
   the event ends. `dofinansowanie`, `konkurs`, `ogloszenie` are _calls_: their life ends at
   `deadline`. `news` never expires. An event that has only a deadline ends at that deadline, so the
   form asks for a start date (§5.1).
2. `ogloszenie` is shown among opportunities, not news.
3. Undated opportunities come last, newest first.
4. Moderators see each other's e-mail address in the history. Users with role `user` see nothing of it.
5. Moderators do everything with entries and raw items. Switches and accounts are for admins only.
6. The panel link is in the main menu, for moderators and admins only; readers see "Start", "Newsy" and the
   account items.
7. `body` is plain text with line breaks. No Markdown, no HTML, no automatic links.
8. A slug is made from the first title and is not editable in the UI.
9. Production had no `entries` rows on 2026-12-28 (checked, read-only), so changing how `sortAt` is
   computed needs no migration. **T1 checks again just before merge**; if there are any, re-saving
   each one is enough.

---

## 2. Requirements (EARS)

**L Public list and entry page**

1. WHEN a visitor opens `/` THEN the page SHALL show published opportunities (every type but `news`)
   ordered by `sortAt` ascending (§3.2).
2. WHEN a visitor picks a type THEN the list SHALL show only that type and the URL SHALL become
   `/?typ=<type>`; opening that URL SHALL give the same view. An unknown `typ` SHALL be ignored.
3. WHEN an entry has ended (§3.1) THEN `list`, `upcoming` and `search` SHALL NOT return it, even if
   the daily archiving has not run yet.
4. WHEN an event's `deadline` has passed AND it has not started THEN its card and page SHALL say
   "Zapisy zamknięte".
5. WHEN a visitor opens `/w/<slug>` of a published or archived entry THEN the page SHALL show it; an
   archived one SHALL carry a notice with the reason. For any other slug the page SHALL say that the
   entry is unavailable, without saying why.
6. WHEN an entry is sponsored THEN "Sponsorowane" SHALL be visible on its card, its page and in RSS
   and iCal. Attribution SHALL always be shown on the entry page and in RSS.
7. WHEN more entries exist than are shown THEN a "Pokaż więcej" button SHALL load them. IF a loaded
   page is short because of server-side filtering THEN the client SHALL keep loading until 20 new
   entries are shown or none are left.

**M Moderation**

1. WHEN a moderator saves a valid new entry THEN it SHALL be stored as `pending`, or published in the
   same transaction if they chose "Opublikuj".
2. WHEN a moderator creates an entry from a raw item in state `manual` **or `waiting_ai`** THEN the
   entry SHALL be created and the raw item SHALL become `processed` in one transaction, whatever the
   `ai` switch says.
3. IF an entry has already ended THEN publishing or restoring it SHALL fail with `invalid`.
4. IF an entry changed since the moderator opened it THEN saving SHALL fail with `conflict` and SHALL
   NOT overwrite the other change. The typed text SHALL stay in the form.
5. WHEN a moderator withdraws an entry THEN a reason SHALL be required and the entry SHALL disappear
   from the site at once and from RSS and iCal within 15 minutes (their cache time, §4.6).
6. WHEN an F §10.1 helper changes an entry (a moderator, a cron or the CLI), or a moderator dismisses,
   reopens or uses a raw item, THEN a `moderationLog` row SHALL be written in the same transaction
   (§3.4). Other raw-item moves (`eraseRawItem`, the `ai` backlog, extraction) are not logged.
7. IF `sponsoring` is off THEN the sponsored checkbox SHALL NOT be shown and the server SHALL refuse
   `sponsored: true` with `switch_off`.
8. WHILE the form of an existing entry has unsaved changes, its status actions SHALL be disabled with
   a visible note, so that an old version cannot be published by mistake.

**A Account and admin**

1. IF the visitor is signed out THEN every `/panel` route SHALL show a sign-in prompt; IF their role
   is too low THEN a "no permission" message. No protected query SHALL be sent in either case.
2. WHEN a password reset is requested THEN the UI SHALL show the same message whether or not the
   request succeeded, except for `rate_limited`.
3. IF `registration` is off THEN the sign-up form SHALL NOT be offered.
4. WHILE `registration` is on, `/panel/konta` and `/panel/przelaczniki` SHALL show a warning. It is
   never turned off automatically.
5. WHEN an admin turns on a switch whose backlog is not empty THEN the UI SHALL ask for a backlog
   mode before it sends the change. Only `ai` and `discord*` have a backlog, so this becomes reachable
   when 3.4 and 3.3 unblock them (§5.1); until then component tests cover it.
6. WHEN an admin ends a user's sessions THEN all `authSessions` rows of that user SHALL be deleted.

---

## 3. Contract changes

These go into PR C1 and update `foundation.md` in the same PR.

### 3.1 When an entry ends (**new** `convex/lib/entryDates.ts`)

A pure module without server imports, so the frontend may import it.

| Export                                                                     | Meaning                                                                                                                        |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `isEventType(type)`                                                        | `event`, `szkolenie`, `hackathon`                                                                                              |
| `activeUntil(entry): number \| null`                                       | events: `endsAt ?? (startsAt + 6 h) ?? deadline ?? null`; calls: `deadline ?? endsAt ?? null`; news: `null`                    |
| `hasEnded(entry, now)`                                                     | `activeUntil(entry)` is a number `< now`                                                                                       |
| `entryTiming(entry, now): "ended" \| "ongoing" \| "signup_closed" \| null` | first match wins: `hasEnded` → `ended`; event with `startsAt ≤ now` → `ongoing`; event with `deadline < now` → `signup_closed` |
| `sortAtOf(entry, createdAt)`                                               | §3.2; moved here from `entries.ts`                                                                                             |

`now` is an argument, never read inside. A call with only `startsAt` (opens, no closing date) never
ends by itself.

**Date-only convention.** Timestamps have no "time unknown" flag. A start without a time is stored as
00:00 and an end or deadline without a time as 23:59, both in `Europe/Warsaw`. The UI hides exactly
these times. On **every** save, also when only the type was changed, the form checks: an event with a
start at 00:00 and no end gets the end 23:59 of the same day. The filled-in end is visible in the form
and can be changed. 3.4 must follow the same convention.

### 3.2 `sortAt` (changes D33)

| Type   | `sortAt`                                      |
| ------ | --------------------------------------------- |
| events | `startsAt ?? deadline ?? endsAt ?? undated`   |
| calls  | `deadline ?? endsAt ?? undated`               |
| news   | `NEWS_SORT_BASE − (publishedAt ?? createdAt)` |

`undated` = `UNDATED_SORT_BASE − (publishedAt ?? createdAt)`. `UNDATED_SORT_BASE = 1e14` and
`NEWS_SORT_BASE = 2e14` are exported from `entryDates.ts`. An undated value is larger than any real
date, so ascending order puts undated entries last and the newest of them first. News lie above
`UNDATED_SORT_BASE` and everything else below it, so an index range can leave news out without reading
them. `sortAt` is an ordering key and must never be displayed. `from: now` therefore keeps undated
entries but still drops events under way, so the opportunity list does **not** pass `from`.

Example: a training with sign-up until 1 March, held on 15 March. Before: archived on 2 March. Now:
sorted by 15 March, "Zapisy zamknięte" from 2 March, archived on 16 March.

### 3.3 `api.entries.queries.list`: two **new** optional arguments

- `excludeNews?: boolean` (default `false`). With `sort: "date"` it is the index range
  `sortAt < UNDATED_SORT_BASE`; with `"published"` a filter.
- `sort?: "date" | "published"` (default `"date"`): `"date"` pages on `by_status_sortAt`,
  `"published"` on `by_status_publishedAt`. `from`/`to` apply to the chosen key.

Return types do not change. F §12's news call becomes
`list({ type: "news", sort: "published", order: "desc", includeSiteOnly: true })`.

### 3.4 `moderationLog` (**new** table, owner `convex/moderation/tables.ts`)

| Field            | Type               | Notes                                                    |
| ---------------- | ------------------ | -------------------------------------------------------- |
| `action`         | `ModerationAction` | **new** enum, below                                      |
| `at`             | number             |                                                          |
| `by`             | `Id<"users">`?     | Absent = cron or CLI.                                    |
| `entryId`        | `Id<"entries">`?   | At least one of `entryId` and `rawItemId` is set.        |
| `rawItemId`      | `Id<"rawItems">`?  |                                                          |
| `reason`         | string?            | The archive or withdraw reason value, never free text.   |
| `fields`         | string[]?          | `edit` only: names of changed fields, never their values |
| `relatedEntryId` | `Id<"entries">`?   | `merge` only: the other entry.                           |

Indexes `by_entry_at [entryId, at]`, `by_rawItem_at [rawItemId, at]`.
`ModerationAction` = `create`, `edit`, `publish`, `restore`, `reject`, `archive`, `withdraw`, `merge`,
`feature`, `unfeature`, `dismiss`, `reopen`.

Why a table and not a field: with several moderators the second change would erase the first name,
and history that was not recorded cannot be rebuilt. It holds no entry text, so erasing content on
request never needs to touch it.

**new** `convex/lib/moderationLog.ts` exports `logModeration(ctx, row)`. The F §10.1 helpers call it, so
no caller can forget; the raw-item mutations of §4.3 call it directly (`dismiss`, `reopen`; using an
item is the entry's `create` row, which then also has `rawItemId`). Signature changes, all optional and
additive: `archiveEntry(ctx, id, reason, { by? })`, `withdrawEntry(ctx, id, reason, { by? })`,
`setFeatured(ctx, id, until, { by? })`. `insertEntry` logs `create` with `createdBy`; `patchEntry` logs
`edit` only if a field really changed; `mergeEntry` logs `merge` on both entries, besides the `reject`
or `withdraw` of the duplicate.

### 3.5 Raw items by hand while AI is off

The code already allows `waiting_ai → manual` without an `extraction`; F §10.5 lists only the `ai`
backlog and `eraseRawItem` as callers. **Contract change, wording only:** add "a moderator picks the
item up or dismisses it (3.2)" to that row. `transitionRawItem` does not change. A moderator's
mutation makes both steps in one transaction: `waiting_ai → manual → processed`, or
`waiting_ai → manual → discarded` (`dismissed`).

The 9 items that wait on production can thus be handled one by one. Items nobody touched stay in
`waiting_ai` and are still the `ai` backlog later. If an extraction is running at that moment, its
late result gets `conflict` or `invalid`, depending on where the item is by then. 3.4 must therefore
check `state` first, as F §10.5 says, and treat anything but `waiting_ai` as "a human was faster"
([ai-form-fill.md](ai-form-fill.md) §4.1).

### 3.6 Other shared changes

- **new** `api.accounts.queries.me({})` (publicQuery) → `{ role: Role; email?: string } | null`.
- `searchText` (F §12 note): the copy without diacritics holds only the words that change.
- `src/app/router.tsx`: the default export of `feature.tsx` may be one feature **or an array** of them,
  because the glob allows one file per folder and the panel has several routes. A feature may also have
  **new** `links?: { place: "menu" | "account" | "footer" | "panel"; label: string; minRole?: "moderator" | "admin" }[]`.
  `navLabel` stays for the public main menu; `menu` adds a main-menu link that may need a role, `account`
  is the entry at its right end. All of these links are built **only** from registered
  features, so no link can lead to a route that is not deployed yet.

---

## 4. Backend functions

Errors are F §5.2 codes. Every moderator and admin function also throws `unauthenticated` and
`forbidden`. Ids that come from a URL are taken as `v.string()` and checked with `normalizeId`, so a
mistyped address gives "not found" instead of a crash. `numItems` is clamped to 1–50 (raw items:
1–20), `limit` to 1–20.

### 4.1 Public (`convex/entries/queries.ts`, publicQuery)

Common order: index → `isListed` (or `isViewable`) → not ended (§3.1) → site-only filter →
`toPublicEntry`. Switches respected through these helpers: `sponsoring`, `promo.source:<key>`.

| Function    | Arguments                                                                                                   | Returns                         | Notes                                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `list`      | `type?, stage?, tag?, from?, to?, featured?, order?, includeSiteOnly?, excludeNews?, sort?, paginationOpts` | `PaginationResult<PublicEntry>` | See below the table.                                                                                                                           |
| `getBySlug` | `slug, includeSiteOnly?`                                                                                    | `PublicEntry \| null`           | `isViewable`; an ended but not yet archived entry is still returned.                                                                           |
| `upcoming`  | `type?, limit, includeSiteOnly?`                                                                            | `PublicEntry[]`                 | `by_status_startsAt`, `startsAt ≥ now`; reads on until `limit`, the end or 1024 scanned rows. This is the endpoint for the landing page (4.3). |
| `search`    | `query, type?, limit, includeSiteOnly?`                                                                     | `PublicEntry[]`                 | `search_text` with `status = published`; reads on until `limit` or the 1024-hit scan limit. Trimmed; empty → `[]`; cut to 200 characters.      |

`list` in detail:

- `type` filters on the query; `tag`, `stage`, ended, site-only and sponsoring are post-filters. A `type`
  other than `news` uses the same index range as `excludeNews`.
- `featured: true` pages on `by_status_featuredUntil` with `featuredUntil > 0`, ordered by that field;
  `featuredUntil > now` is a post-filter, `sort` is ignored and `from`/`to` are post-filters. `now` must not
  be in the index range: Convex accepts a cursor only for exactly the same query.
- The server always sets `maximumRowsRead: 200` itself and ignores the client's value. A page can thus be
  short or empty while `isDone` is `false`; clients keep loading (L7).
- The 200-row limit applies when a page is first read, not when it is read again up to a known end
  (`endCursor`).

### 4.2 Crons (`convex/entries/crons.ts`, internalMutation)

- `archivePastDeadline({ cursor? })`: pages of 100 over `published` with `sortAt ≤ now`; archives
  (`expired`) every entry for which `hasEnded` holds; reschedules itself while there are more. An
  entry whose `sortAt` is in the future cannot have ended, except an event without a start whose
  `deadline` is after its `endsAt`; the form refuses that. Runs at 03:00 UTC (04:00 or 05:00 in Łódź).
  The 6 h in §3.1 keeps an event stored as "today 00:00" from being archived that same morning.
- `expireFeatured({ cursor? })`: pages of 100 over `by_status_featuredUntil` with
  `0 ≤ featuredUntil ≤ now`; calls `setFeatured(null)`. The lower bound matters: a missing value sorts
  before every number, so without it the cron would touch entries that were never featured.

`cursor` is a **new** optional argument, an opaque string that also carries the `now` of the first run, so
that every page asks exactly the same query. `convex/crons.ts` does not change. No switch governs either cron.

### 4.3 Moderation (`convex/moderation/`)

**new** `contract.ts`: Zod schemas and limits shared by the form and the server, no server imports.
`EntryFields` (strict):

| Field                            | Rule                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `type`                           | `EntryType`                                                                                                                   |
| `title`, `summary`               | trimmed, 1–200 and 1–400 characters                                                                                           |
| `body`                           | ≤ 10 000                                                                                                                      |
| `organizer`, `location`          | ≤ 200                                                                                                                         |
| `amountText`                     | ≤ 100                                                                                                                         |
| `url`                            | `https`, ≤ 2000, no user name or password in it (settles the F §7 "URLs" note for entries)                                    |
| `tags`                           | ≤ 10, each ≤ 40                                                                                                               |
| `amountMaxPln`                   | integer ≥ 0                                                                                                                   |
| `startsAt`, `endsAt`, `deadline` | integers, years 2000–2100; `endsAt ≥ startsAt`; for events `deadline ≤ endsAt`, or `deadline ≤ startsAt` when there is no end |
| `isOnline`, `stages`, `cost`     | as F §4.2                                                                                                                     |
| `sponsored`, `noCrosspost`       | boolean                                                                                                                       |

All text must be well-formed Unicode (as in `ingest/contract.ts`). A Zod failure → `invalid`.

Queries (moderatorQuery), all **new**:

| Function        | Arguments                | Returns                                                                                                                                                                                                                      |
| --------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listRawItems`  | `state, paginationOpts`  | page of `{ _id, state, sourceName, excerpt, url?, postedAt?, receivedAt, discardReason?, erased }`, newest first; `excerpt` ≤ 300 characters                                                                                 |
| `getRawItem`    | `rawItemId: string`      | the same plus full `text`, `entryId?`, `attribution?`, `noCrosspostLocked`, `history` (as in `getEntry`) \| `null`                                                                                                           |
| `listEntries`   | `status, paginationOpts` | page of `{ _id, slug, type, title, status, startsAt?, endsAt?, deadline?, publishedAt?, featuredUntil?, sponsored, sourceName, updatedAt }`, `by_status_publishedAt` descending (never published: by creation, newest first) |
| `getEntry`      | `entryId: string`        | all editable fields, `status`, reasons, `slug`, `updatedAt`, `sourceName`, `noCrosspostLocked`, `mergedInto?` (title and id), `rawItem?`, `history` (last 50: `{ action, at, byEmail?, reason?, fields? }`) \| `null`        |
| `searchEntries` | `query, limit`           | like `listEntries` rows, `pending`, `published` and `archived` only; for choosing a merge target                                                                                                                             |

Mutations (moderatorMutation), all **new**; `by` is always `ctx.viewer.userId`:

| Function         | Arguments                                   | Returns             | Own errors                                                                                                               |
| ---------------- | ------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `createEntry`    | `fields, publish, rawItemId?`               | `{ entryId, slug }` | `invalid`; `not_found` (raw item); `conflict` (raw item already `processed` or `discarded`); `switch_off` (`sponsoring`) |
| `updateEntry`    | `entryId, expectedUpdatedAt, patch`         | `null`              | `invalid`, `not_found`, `conflict` (changed meanwhile or terminal status), `switch_off`                                  |
| `publishEntry`   | `entryId`                                   | `null`              | `invalid` (ended), `not_found`, `conflict`. Also restores an archived entry.                                             |
| `rejectEntry`    | `entryId`                                   | `null`              | `not_found`, `conflict`                                                                                                  |
| `archiveEntry`   | `entryId, reason: "cancelled"\|"manual"`    | `null`              | `not_found`, `conflict`                                                                                                  |
| `withdrawEntry`  | `entryId, reason: "error"\|"spam"\|"legal"` | `null`              | `not_found`, `conflict`. `duplicate` comes only from merging.                                                            |
| `setFeatured`    | `entryId, until: number \| null`            | `null`              | `invalid` (not in the future), `not_found`, `conflict`                                                                   |
| `mergeEntries`   | `duplicateId, targetId`                     | `null`              | `not_found`, `conflict`                                                                                                  |
| `dismissRawItem` | `rawItemId`                                 | `null`              | `not_found`, `conflict`                                                                                                  |
| `reopenRawItem`  | `rawItemId`                                 | `null`              | `not_found`, `conflict` (also for an erased item)                                                                        |

- **`createEntry`**: without `rawItemId` the source is `manual`. With it: `sourceKey` from the raw
  item, `sourceRef` = `externalId`, `rawItemId` set. The moderator cannot choose another source, so
  attribution and `noCrosspost` cannot be lost.
- **`noCrosspost`** is copied from the source by `insertEntry`, which ignores the caller's value. So
  `createEntry` applies `noCrosspost: true` with `patchEntry` in the same transaction (this adds an
  `edit` log row) and ignores `false`. `noCrosspostLocked` is true when a contributing source forbids
  crossposting; the form then shows the checkbox checked and disabled and never sends the field.
- **`patch`** holds changed fields only (F §10.1: an unchanged `sponsored: true` would be refused).
  Convex drops `undefined` in arguments, so an emptied optional field is sent as `null` and the
  mutation turns it into `undefined`. The server validates the entry **after** applying the patch.
- **Switches.** `sponsoring` as above. Creating by hand ignores `ai`, `scraping*` and
  `ingest.source:*` on purpose: those govern automatic steps. Discord switches are handled by the
  helpers. No `discordRoutes` row exists yet, so a publication ends as `no_route` and nothing is
  queued; entries published before 3.3 will not be posted to Discord later on their own.

### 4.4 Switches (`convex/switches/queries.ts`, adminQuery, **new**; `set` exists)

| Function     | Arguments              | Returns                                                                                                                                                                                                                                                                                   |
| ------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adminState` | `{}`                   | `{ switches: { key, enabled, updatedAt?, byEmail? }[], sources: { key, name, kind, lastRunAt?, lastOkAt?, lastItemCount?, lastError? }[] }`: static keys plus `scraping.source`, `ingest.source` and `promo.source` for each source, and Discord keys for each channel in `discordRoutes` |
| `backlog`    | `key`                  | `{ count, capped, estimatedCostUsd? }`; unknown key → `invalid`. A separate query, because counting reads up to 200 full raw items.                                                                                                                                                       |
| `history`    | `key?, paginationOpts` | page of `{ key, from, to, at, byEmail?, reason?, backlog?, backlogCount? }`, newest first                                                                                                                                                                                                 |

`estimatedCostUsd` = count × `AI_COST_PER_ITEM_USD`, only for `ai` and only if that variable is set.
`ingestTokenHash` and `ingestTokenRotatedAt` are never returned.

### 4.5 Accounts (`convex/accounts/`, **new** except `setRole`)

| Function                     | Wrapper       | Arguments        | Returns                                                       | Errors                                                        |
| ---------------------------- | ------------- | ---------------- | ------------------------------------------------------------- | ------------------------------------------------------------- |
| `queries.me`                 | publicQuery   | `{}`             | §3.6                                                          | –                                                             |
| `queries.listAccounts`       | adminQuery    | `paginationOpts` | page of `{ userId, email?, emailConfirmed, role, createdAt }` | –                                                             |
| `mutations.setRole` (exists) | adminMutation | `userId, role`   | `null`                                                        | `conflict`: last admin, or an unconfirmed e-mail being raised |
| `mutations.endSessions`      | adminMutation | `userId`         | `{ ended: number }`                                           | `not_found`                                                   |

`endSessions` deletes the `authSessions` rows, as runbook §6 does by hand today. An access token
already issued works for up to 1 h, so the screen advises lowering the role first; roles are read on
every call and take effect at once.

### 4.6 Vercel functions (`api/feed.ts`, `api/ical.ts`)

- Both use `list` without `includeSiteOnly`. `feed` and `ical-generator` are already installed.
- **RSS:** the 50 most recently published (`sort: "published"`, `desc`, every type). Item: title
  (prefix `[Sponsorowane]` if so), summary, attribution, link `<SITE_URL>/w/<slug>`, `guid` = that link.
  Site-only news is filtered out after a page is read, so the handler keeps reading until it has 50
  items, the list ends, or it has read 10 pages.
- **iCal:** events with `startsAt`, read page by page with `excludeNews`, until 200 entries, the end, or
  10 pages. Stable UID `<slug>@kwadratowy-kompas`; date-only entries become all-day events on the Warsaw
  date. No end → 6 h, or the whole day. `list`, not `upcoming`, so an event does not vanish from
  calendars on its own day.
- `api/` may not import code from `convex/`, `entryDates.ts` included. `api/ical.ts` therefore has its
  own `Record<EntryType, boolean>` of event types (type-only import, so a new type fails the type
  check), its own 6 h constant, and checks 00:00 and 23:59 in Warsaw with
  `Intl.DateTimeFormat`. An event is all-day when it starts at 00:00 and ends at 23:59 or
  has no end. The iCal end date is exclusive: the day **after** the last day.
- Success: `Cache-Control: public, s-maxage=900`. Convex unreachable or misconfigured → 503
  `{ "error": "unavailable" }`, not cached, details only in the log.

---

## 5. Screens

### 5.1 Routes

| Route                   | Who       | Content                                                                                                                                                                |
| ----------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                     | everyone  | search, type filter, featured section (up to 3), opportunity list; RSS and calendar links                                                                              |
| `/w/:slug`              | everyone  | entry page                                                                                                                                                             |
| `/newsy`                | everyone  | news, newest first; menu item "Newsy"                                                                                                                                  |
| `/konto`                | everyone  | sign in, reset, code, sign-up; signed in: e-mail, role, "Wyloguj", links to the panel (from `links`, by role)                                                          |
| `/panel`                | moderator | queue: "Do opisania ręcznie" (`manual`; "Do sprawdzenia" from PR F1 of [ai-form-fill.md](ai-form-fill.md) on), "Czeka na AI" (`waiting_ai`), "Odrzucone" (`discarded`) |
| `/panel/wpisy`          | moderator | entries by status, `?status=`                                                                                                                                          |
| `/panel/wpisy/nowy`     | moderator | form; `?surowa=<rawItemId>` shows the raw text above it                                                                                                                |
| `/panel/wpisy/:entryId` | moderator | form, actions, history                                                                                                                                                 |
| `/panel/przelaczniki`   | admin     | switches, source status, history                                                                                                                                       |
| `/panel/konta`          | admin     | accounts and roles                                                                                                                                                     |

The panel is loaded lazily, so readers do not download it. Hiding a screen is only convenience; the
wrappers are the protection.

**Home.** With text in the search field the list shows `search` results (up to 20, news included) and
the featured section is hidden; the query waits 300 ms after the last key. State lives in the URL
(`?q=`, `?typ=`). A featured entry also stays in its normal place in the list.

**Layout** of `/`, `/w/:slug` and `/newsy`, with what each card, row and page shows:
[new-look.md](new-look.md) §5. **Main date:** events → start or range; calls → "Do <deadline>"; none → "Bez terminu". Dates always in `Europe/Warsaw`.

**Attribution** on the entry page: "Źródło: …" and, below it, the source's promo line when `promos` has
one.

**Raw item in the form.** The full text is shown as plain text, never as HTML, with its source, date and
link. The form is prefilled only with the item's `url`, if it passes the `url` rule (from PR F1 of
[ai-form-fill.md](ai-form-fill.md) on, also with what the model found, §6 there). Buttons: "Opublikuj"
(primary), "Zapisz jako szkic", "Odrzuć pozycję" (can be undone from the queue). The item's history is
shown below the text.

**Form hints.** An event with a deadline and no start shows a hint (§5.3) that does not block saving.
The `noCrosspost` checkbox is labelled "Nie przekazuj dalej na inne serwery Discord".

**Form and live data.** A form without unsaved changes follows the live entry, `updatedAt` included. With
unsaved changes it keeps the version it started from, so another person's change gives `conflict`. Since
status actions are disabled then (M8), a moderator cannot cause a conflict with themselves.

**Entry actions** depend on status: `pending` → publish, reject; `published` → archive, withdraw,
feature, merge; `archived` → restore, withdraw, merge; `rejected` and `withdrawn` → read-only. Withdraw
and reject are final, so each sits in its own section with a confirm button (withdraw also with a
reason); no modal windows.

**Switches.** Each row has a plain-language description, state, who changed it and when, and an optional
reason. `ai` (until PR F2 of [ai-form-fill.md](ai-form-fill.md)) and `discord*` (until 3.3) **cannot be turned on in the UI**, with a note why:
today they would queue work that nothing carries out. The CLI is not limited. `mcp`, `submitForm`,
`reminders` and `digest` can be switched both ways, with a note that nothing uses them yet. A count that
hit its cap is shown as "200+" or "1000+", and the cost as "co najmniej".

### 5.2 States

| State         | Behaviour                                                                                                                                                       |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading       | text in a `role="status"` region; layout and heading are already there                                                                                          |
| Empty         | a sentence and, where it helps, one action                                                                                                                      |
| Error         | a failed query → `RouteError` (exists), on the reader pages a retry ([new-look.md](new-look.md) §5.5); a failed mutation → message next to the form, input kept |
| Offline       | no Convex URL: heading plus one sentence; no Convex hook is called                                                                                              |
| Disconnected  | the banner (`BackendStatus`) also appears when the connection is lost for more than 10 s later on; a save in progress says it is still waiting                  |
| Signed out    | prompt with a link to `/konto?powrot=<path>`; only a path that starts with `/panel` is accepted                                                                 |
| No permission | message and the name of the needed role                                                                                                                         |

### 5.3 Polish copy

| Where                           | Text                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Loading                         | Wczytuję…                                                                                            |
| Home, empty                     | Nie ma teraz otwartych okazji. Zajrzyj wkrótce.                                                      |
| Home, empty with a filter       | Brak okazji tego typu. — button "Pokaż wszystkie"                                                    |
| Search, no results              | Nic nie znaleźliśmy dla „{q}”. Spróbuj krótszego hasła.                                              |
| News, empty                     | Nie ma jeszcze newsów.                                                                               |
| Offline page                    | Ta strona potrzebuje połączenia z serwerem.                                                          |
| Entry unavailable               | Ten wpis jest niedostępny. — link "Zobacz aktualne okazje"                                           |
| Archived: expired               | Ten wpis jest już nieaktualny: termin minął.                                                         |
| Archived: cancelled             | Odwołane przez organizatora.                                                                         |
| Archived: manual                | Ten wpis jest w archiwum.                                                                            |
| Labels                          | Zapisy zamknięte · Trwa · Zakończone · Bez terminu · Wyróżnione · Sponsorowane                       |
| Entry link                      | Przejdź do strony organizatora                                                                       |
| Types                           | Dofinansowanie · Konkurs · Hackathon · Szkolenie · Wydarzenie · News · Ogłoszenie                    |
| Queue, empty                    | Kolejka jest pusta. — button "Dodaj wpis"                                                            |
| Queue, `waiting_ai`             | AI jest wyłączone albo jeszcze nie skończyło. Możesz opisać te pozycje ręcznie.                      |
| After publishing                | Opublikowano. — link "Zobacz na stronie"                                                             |
| Personal data hint in form      | Nie przepisuj prywatnych telefonów ani adresów. Kontakt do organizatora jest w porządku.             |
| Withdraw section                | Wycofanie jest ostateczne: wpis zniknie ze strony i nie da się go przywrócić.                        |
| Withdraw reasons                | Błąd · Spam · Prośba prawna                                                                          |
| Reject section                  | Odrzucenie jest ostateczne: tego wpisu nie da się potem opublikować.                                 |
| Unsaved changes                 | Masz niezapisane zmiany. Zapisz je, żeby użyć tych przycisków.                                       |
| Event with a deadline, no start | Bez daty rozpoczęcia wydarzenie zniknie z listy po terminie zapisów.                                 |
| Sign-up ends after the event    | Zapisy kończą się po rozpoczęciu wydarzenia. Podaj godzinę końca zapisów albo koniec wydarzenia.     |
| Time that does not exist        | Ta godzina nie istnieje: tej nocy zegary przechodzą na czas letni. Wybierz inną.                     |
| `conflict` on save              | Ktoś zmienił ten wpis w międzyczasie. Skopiuj swoje zmiany i odśwież stronę.                         |
| `invalid` on publish, ended     | Daty tego wpisu już minęły. Popraw je, żeby opublikować.                                             |
| `forbidden`                     | Nie masz uprawnień do tej strony. Potrzebna rola: {rola}.                                            |
| Signed out                      | Zaloguj się, żeby otworzyć panel.                                                                    |
| Sign-in failed                  | Nie udało się zalogować. Sprawdź e-mail i hasło albo ustaw nowe hasło.                               |
| Reset requested                 | Jeśli to konto istnieje, wysłaliśmy kod. Jest ważny 15 minut.                                        |
| `rate_limited`                  | Za dużo próśb o kod. Ostatni kod działa przez 15 minut, a o nowy poproś za godzinę.                  |
| Code failed                     | Kod jest błędny albo wygasł.                                                                         |
| Any other error                 | Coś poszło nie tak. Spróbuj ponownie.                                                                |
| Switch nothing uses yet         | Nic jeszcze nie korzysta z tego przełącznika.                                                        |
| Warning, `registration` on      | Rejestracja jest włączona: każdy może teraz założyć konto. Wyłącz ją, gdy nowa osoba potwierdzi kod. |
| Switch not available yet        | Ta funkcja jeszcze nie działa, więc nie można jej włączyć.                                           |
| `registration` description      | Włącz tylko na czas zakładania konta i od razu wyłącz.                                               |

Errors are recognised by `ConvexError.data.code`. Anything else is the general message of that screen;
the text of an unknown error is never displayed.

### 5.4 Sign-in flows

1. **Sign in** → signed in, or, for an unconfirmed account, the code step.
2. **Code step** sends the code **with the password** (F §9). The password is kept only in component
   state; after a reload the person signs in again and gets a new code.
3. **Reset:** e-mail → always go on to "code + new password" → signed in.
4. **Sign-up** (only while `registration` is on) → code step. On failure offer the reset flow.

Adding a moderator: an admin turns `registration` on, the person signs up and confirms the code, the
admin turns it off and raises the role in `/panel/konta`. No terminal needed.

### 5.5 Accessibility

- The repo's `apple-design` skill applies. Everything works with the keyboard alone, in visual order,
  with a visible focus.
- On navigation, focus moves to the new page's `h1` and `document.title` changes; not on first load.
- The type filter is a group of links with `aria-current`; status views and queue sections likewise.
- Every field has a `label`. Errors use `aria-describedby` and `aria-invalid`; after a failed save
  focus goes to the first bad field.
- Results of actions and the number of search results are announced in a `role="status"` region that
  is mounted from the start.
- After "Pokaż więcej" focus stays on the button, or moves to the first new entry if it is gone.
- Labels are text, never colour alone. Dates use `<time dateTime>`.
- Code field: `autocomplete="one-time-code"`, `inputmode="numeric"`; passwords use `current-password`
  and `new-password`.
- Width, enlarged text, contrast, focus, target size, reduced motion and forced colours:
  [new-look.md](new-look.md) §6.

---

## 6. Never exposed publicly

- Anything from `rawItems` (text, `externalId`, state, extraction), and that an entry came from one.
- `moderationLog`, `createdBy`, who switched what, roles, e-mail addresses.
- Entries in `pending`, `rejected`, `withdrawn` or merged. `getBySlug` answers `null` for all of them,
  the same as for a slug that never existed.
- `sources.name`, errors, run data and token fields. Public pages show only `attribution`.
- Site-only entries outside the SPA (R7.4): only `src/` passes `includeSiteOnly: true`. RSS and iCal do not.

---

## 7. Launch and link previews (3.7)

Until 3.7 ships, preview bots get a 501 for `/w/<slug>`. People who open the link see the page, but a
link pasted on LinkedIn, Facebook, WhatsApp, Slack or Discord has no title or summary, and the
platform may remember the failed preview for some time.

So this release can go live and be used by the team and by visitors who come directly. **Do not
announce it or post `/w/…` links on social media before 3.7.** 3.7 depends only on `list` and
`getBySlug`, so it can start right after PR B1.

---

## 8. Test plan

- **`convex-test`, public queries:** each with and without `includeSiteOnly`; ended entries left out;
  undated and ongoing ones present; `upcoming` and `search` still fill up to `limit`; clamps; `null`
  for pending, rejected, withdrawn, merged and unknown slugs; the returned object has exactly the
  `PublicEntry` keys.
- **Dates:** `activeUntil`, `sortAtOf` and `entryTiming` as tables per type; the archiving cron at
  03:00 UTC in summer and in winter time: a deadline of yesterday 23:59 is archived, an event that
  starts today 00:00 is not; more than 100 entries. `src/lib/dates.ts`: both clock-change
  days of 2027, the doubled hour (earlier instant), the skipped hour (no result), 00:00 and 23:59, and a run
  with the process in another time zone. `expireFeatured` leaves a never-featured entry
  untouched, `updatedAt` and log included.
- **`list` paging:** news are not returned and not read with `excludeNews`; an empty page with
  `isDone: false` does not stop the client.
- **Moderation:** each mutation for `user` (`forbidden`), signed out and `moderator`; the raw-item paths
  from `waiting_ai` with `ai` off **and** on; nothing is written when a later step fails; the stale
  `expectedUpdatedAt`; clearing a field with `null`; the expected log rows with the right `by`;
  `noCrosspost: true` is stored for an open source, and `false` for a restricted source neither fails
  nor unlocks it; the date rules of `EntryFields`, an event whose deadline is after a start without an
  end included.
- **Switch tests:** `sponsoring` off → `createEntry` and `updateEntry` refuse, `list`, `getBySlug`,
  `upcoming` and `search` hide a sponsored entry; on → they show it. `promo.source:<key>` off → no
  promo line, attribution stays. `ai`, `scraping` and `ingest.source:<key>` off → `createEntry` still works.
- **Goal chain:** one test signs in as a moderator, calls `createEntry` from a `waiting_ai` item with
  `publish: true` and `ai` off, then reads it through the public `list` and `getBySlug` signed out.
- **Component tests** (mocked Convex hooks): every state of §5.2; form validation, sending only
  changed fields, input kept after an error; the sign-in steps; the backlog question; focus rules;
  status actions disabled with unsaved changes and enabled after saving; a type change to an event fills in
  the end; the locked `noCrosspost` checkbox; the message for a time that does not
  exist; the `registration` warning; links only to registered routes.
- **`api/_tests`:** RSS and iCal with a stubbed client: `includeSiteOnly` never sent, sponsored label,
  all-day events on the right date with the process in UTC, a two-day all-day event ending on the exclusive
  date, reading on when a page is mostly filtered out, the page limit, 503 path.
- **Offline Playwright smoke** proves: the bundle starts, `/`, `/newsy`, `/w/x`, `/konto` and `/panel`
  render their offline state, the menu links that exist at that point work. It **cannot**
  prove sign-in, permissions, real data, live updates or e-mail, because there is no backend.
- **By hand, on a local backend with `npm run seed` done, before M1 is called done:** sign in → create
  from a raw item → publish → see it in a private window without reloading the list → edit → withdraw →
  see it gone. Keyboard only, once; at 360 px, once. The result goes into the PR.

---

## 9. Dependencies

This release adds no new dependency.

- **Dates:** `src/lib/dates.ts` uses the built-in `Intl.DateTimeFormat` with `timeZone: "Europe/Warsaw"`.
  Not using a library for this is a deliberate exception to "prefer a library", decided by the product
  owner.
  - Reading and formatting a timestamp is plain `Intl`.
  - Warsaw date and time → timestamp: Warsaw is only ever UTC+1 or UTC+2, so the code builds both
    candidates and returns the one that `Intl` formats back to the same date and time. If both match
    (the hour that occurs twice in autumn), it takes the earlier instant. If none matches (the hour
    skipped in spring), the time does not exist and the form reports it (§5.3).
  - There is no general time-zone arithmetic.
- **Forms:** native form controls, React state and Zod, which is already installed. A form library would
  pay off with dynamic, nested forms; this is one flat form.
- **Date fields:** native `date` and `time` inputs.
- **Markdown:** none (assumption 7).

---

## 10. Acceptance criteria

- [ ] With `ai` off, a moderator can sign in, create an entry by hand or from a `waiting_ai` item,
      publish it, and it appears on `/` and `/w/<slug>` for a signed-out visitor.
- [ ] Undated opportunities and events under way are on the list; an ended one is not.
- [ ] An event with closed sign-up stays listed with "Zapisy zamknięte" and is archived after it ends.
- [ ] A withdrawn entry disappears from `/` and `/w/<slug>` at once and from RSS and iCal within 15
      minutes; runbook §7 step 1 describes the screen instead of saying that there is none.
- [ ] Every entry shows in the panel who did what and when.
- [ ] A site-only news entry is on `/newsy` and absent from RSS and iCal.
- [ ] An admin can change every switch except `ai` and `discord*` (they can only be turned off until PR F2 of [ai-form-fill.md](ai-form-fill.md)
      and 3.3), change roles and end sessions without the terminal.
- [ ] A user without the role can neither see nor call anything from the panel.
- [ ] All tests of §8 exist and `npm run verify` is green in every PR.

---

## 11. Tasks

One task is about one commit. Every task ends with `npm run verify`; tasks under `convex/` also with
`npx convex codegen` when a file is added. "Tests" means test files next to the code. C1 mixes hot files
with others (`specs/foundation.md`, `convex/entries/*`, `convex/accounts/queries.ts`), so it needs the
PR checkbox "Zmiana plików wspólnych uzgodniona z zespołem" ticked by a human.

### PR C1: backend contract

| Task | Work                                                                                                                                                                                                          | Done when                                                                                                                  | May touch                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1   | `entryDates.ts`; helpers use the new `sortAtOf`; `searchText` keeps only the folded words that differ                                                                                                         | the tables of §3.1 and §3.2 are tests; "lodz" finds "Łódź" and an unaccented word appears once; assumption 9 checked again | `convex/lib/entryDates.ts`, `convex/lib/entries.ts`, tests, `convex/_generated/**`, `specs/foundation.md` (D33, §4.2, §10, §12)                                                 |
| T2   | `moderationLog` table, enum, `logModeration`, helpers write it                                                                                                                                                | each helper writes exactly one row (merge as in §3.4); cron and CLI rows have no `by`; `schema.test.ts` covers the table   | `convex/moderation/tables.ts`, `convex/schema.ts`, `convex/schema.test.ts`, `convex/lib/{enums,moderationLog,entries}.ts`, tests, `convex/_generated/**`, `specs/foundation.md` |
| T3   | `me`; new `list` arguments, still a stub; cron `cursor` arguments; §10.5 wording; new names in §14; `foundation.md` also records `featured: true` and the row limit (F §10.2) and the `links` field (F §11.1) | `queries.test.ts` "declares the final args" lists the new ones; `me` is tested for signed out, no profile and each role    | `convex/accounts/queries.ts`, `convex/entries/{queries,crons}.ts`, tests, `convex/_generated/**`, `specs/foundation.md`                                                         |

### PR C2: frontend contract (after C1; T4–T6 can start earlier)

| Task | Work                                                                                                                                                                                                                | Done when                                                                                                                                               | May touch                                                                              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| T4   | `src/lib/dates.ts` on built-in `Intl` (§9): Warsaw date and time ↔ timestamp, formatting, date-only convention                                                                                                      | the `dates.ts` tests of §8                                                                                                                              | `src/lib/dates.ts`, tests                                                              |
| T5   | UI: `Button` variants `secondary` and `danger`; `Textarea`, `Select`, `Field` (label, hint, error), `PageHeading` (title and focus)                                                                                 | component tests for label, error and focus wiring; existing `Button` uses look the same                                                                 | `src/components/ui/**`                                                                 |
| T6   | Router accepts an array and `links`; `src/lib/errors.ts` (`errorCodeOf`); `BackendStatus` notices a later disconnect; shell tests mock `../routes/HomePage`, so they no longer depend on what the home page queries | array and single exports both work; the banner shows after 10 s without a connection and goes away again; `app.test.tsx` passes with any home page      | `src/app/{router,BackendStatus}.tsx`, `src/app/*.test.tsx`, `src/lib/errors.ts`, tests |
| T7   | `src/app/PanelPage.tsx` (role gate, panel menu, states of §5.2); footer and panel menu built from `links`                                                                                                           | tests: offline, loading, signed out, too low a role, allowed; children are not mounted before the check; no "Panel" link while no feature registers one | `src/app/{PanelPage,Layout,router}.tsx`, tests                                         |

### Backend PRs (one after another)

| PR  | Task | Work                                                                                              | Done when                                                                                                                                                                                                                     | May touch                                                                  |
| --- | ---- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| B1  | T8   | `list`, `getBySlug`                                                                               | their tests of §8, `sponsoring`, `promo.source` and paging included; `list` returns the whole pagination result with only `page` replaced (`pageStatus` and `splitCursor` kept), so that `usePaginatedQuery` can split a page | `convex/entries/queries.ts`, tests                                         |
| B1  | T9   | `archivePastDeadline`                                                                             | the cron tests of §8                                                                                                                                                                                                          | `convex/entries/crons.ts`, tests                                           |
| B2  | T10  | `contract.ts`, `createEntry`, `updateEntry`                                                       | tests of §8, the goal chain and both `noCrosspost` cases included                                                                                                                                                             | `convex/moderation/{contract,mutations}.ts`, tests, `convex/_generated/**` |
| B2  | T11  | `publishEntry`, `rejectEntry`, `archiveEntry`, `withdrawEntry`, `dismissRawItem`, `reopenRawItem` | role and wrong-status tests; ended → `invalid`; erased item cannot be reopened                                                                                                                                                | `convex/moderation/mutations.ts`, tests                                    |
| B2  | T12  | `listRawItems`, `getRawItem`, `listEntries`, `getEntry`                                           | role tests; a mistyped id → `null`; the list never returns full raw text; `noCrosspostLocked` and `history` in both `get*` queries                                                                                            | `convex/moderation/queries.ts`, tests, `convex/_generated/**`              |
| B3  | T13  | `upcoming`, `search`                                                                              | their tests of §8                                                                                                                                                                                                             | `convex/entries/queries.ts`, tests                                         |
| B3  | T14  | `setFeatured`, `expireFeatured`                                                                   | expiry with more than 100 rows; a never-featured entry stays untouched; past time → `invalid`                                                                                                                                 | `convex/moderation/mutations.ts`, `convex/entries/crons.ts`, tests         |
| B3  | T15  | `mergeEntries`, `searchEntries`                                                                   | attribution and `noCrosspost` reach the target; the duplicate is not public                                                                                                                                                   | `convex/moderation/{mutations,queries}.ts`, tests                          |
| B4  | T16  | `adminState`, `backlog`, `history`                                                                | role tests; no token field in the result; caps reported                                                                                                                                                                       | `convex/switches/queries.ts`, tests                                        |
| B4  | T17  | `listAccounts`, `endSessions`                                                                     | role tests; only that user's sessions are deleted                                                                                                                                                                             | `convex/accounts/{queries,mutations}.ts`, tests                            |

### Frontend PRs

| PR  | Task | Work                                                                                     | Done when                                                                                                                                                                                                                              | May touch                                                                         | Needs       |
| --- | ---- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------- |
| F1  | T18  | Entry card, home list, type filter, load more                                            | states of §5.2; URL filter; short and empty pages keep loading; the `h1` "Kwadratowy Kompas" stays in every state                                                                                                                      | `src/features/entries/**`, `src/routes/HomePage.tsx`, `e2e/smoke.spec.ts`         | B1, C2      |
| F1  | T19  | Entry page                                                                               | archived, unavailable, attribution, promo line, site-only news                                                                                                                                                                         | `src/features/entries/**`, `e2e/smoke.spec.ts`                                    | T18         |
| F2  | T20  | `/konto`: sign in, sign out, code step, reset, sign-up while `registration` is on        | flows 1–4 of §5.4; `powrot` accepts only `/panel…`; sign-up hidden when off                                                                                                                                                            | `src/features/account/**`, `e2e/smoke.spec.ts`                                    | C2          |
| F3  | T21  | Entry form with the `noCrosspost` checkbox, new-entry page with raw text and its history | validation, date-only convention, hint for an event without a start, a time that does not exist, locked checkbox, input kept after an error                                                                                            | `src/features/moderation/**`                                                      | B2, C2      |
| F3  | T22  | Queue and entry list; menu link "Panel" and panel menu links through `links`             | three queue sections; dismiss and reopen; the links appear                                                                                                                                                                             | `src/features/moderation/**`, `e2e/smoke.spec.ts`                                 | T21         |
| F3  | T23  | Entry page in the panel: edit                                                            | only changed fields are sent; `conflict` keeps the text; a type change fills in the end; form follows live data as in §5.1                                                                                                             | `src/features/moderation/**`                                                      | T22         |
| F3  | T24  | Same page: status actions, reject and withdraw sections, history                         | actions match the status; disabled with a note while there are unsaved changes; reject and withdraw need confirming                                                                                                                    | `src/features/moderation/**`                                                      | T23         |
| F3  | T25  | Docs and the hand test                                                                   | runbook §7 step 1 describes the screen; **M1 hand test of §8 done** and its result in the PR                                                                                                                                           | `docs/runbook-bootstrap.md` (§7), `docs/architecture.md`                          | T24, F1, F2 |
| F4  | T26  | `/newsy`                                                                                 | states of §5.2; site-only news shown                                                                                                                                                                                                   | `src/features/entries/**`, `e2e/smoke.spec.ts`                                    | F1          |
| F4  | T27  | Search and featured section on the home page                                             | the 300 ms wait; URL state; section hidden while searching or when empty                                                                                                                                                               | `src/features/entries/**`, `src/routes/HomePage.tsx`, `e2e/smoke.spec.ts`         | B3, F1      |
| F5  | T28  | Feature, merge, sponsored checkbox                                                       | checkbox only while `sponsoring` is on; merge asks for confirmation in the page; both disabled with unsaved changes                                                                                                                    | `src/features/moderation/**`                                                      | B3, F3      |
| F6  | T29  | `/panel/przelaczniki`                                                                    | backlog question (component test with the block lifted); `ai` and `discord*` cannot be turned on, every other switch works both ways; source status; `registration` warning; menu link for admins only; runbook §4 says what works now | `src/features/switches/**`, `docs/runbook-bootstrap.md` (§4)                      | B4, F3      |
| F7  | T30  | `/panel/konta`                                                                           | `conflict` explained; the advice about ending sessions; `registration` warning; menu link for admins only; runbook §3 and §6 updated                                                                                                   | `src/features/accounts-admin/**`, `docs/runbook-bootstrap.md` (§3, §6)            | B4, F3      |
| V1  | T31  | RSS, iCal; links to both on the home page                                                | tests of §8; event types, 6 h and date-only check as in §4.6; after deploy both addresses open and a calendar app accepts the feed                                                                                                     | `api/{feed,ical}.ts`, `api/_tests/{feed,ical}.test.ts`, `src/routes/HomePage.tsx` | B1, F4      |

**Milestone M1 (the goal):** C1, C2, B1, B2, F1, F2, F3.

### Order and parallel work

- **Strictly one at a time**, because they change `convex/`: C1 → B1 → B2 → B3 → B4.
- **Can run beside the backend lane:** T4–T6 from the start, F2 after C2.
- **Can run beside each other:** F1, F2 and F3 once their needs are met; later F5, F6 and F7, and F4
  beside any of them. F4 and V1 both touch `HomePage.tsx`, so V1 comes after F4.
- `docs/runbook-bootstrap.md` is changed in F3, F6 and F7, and `e2e/smoke.spec.ts` in F1–F4: rebase, and
  merge such PRs one after another.

---

## 12. Notes for later items

- **3.3:** entries published before Discord works were never queued. Decide whether to post any of them
  by hand. Remove the "cannot be turned on" note for `discord*`, and add the channel and ping fields.
- **3.4:** [ai-form-fill.md](ai-form-fill.md). The note for `ai` on the switches screen stays until PR F2 of that spec.
- **3.5, 4.3:** `search` and `upcoming` are ready after B3. `upcoming` drops an event once its start has
  passed, so a date-only event (stored as 00:00) is missing on its own day. The landing widget must decide
  whether to use `list` instead, as iCal does.
- **3.7:** may start after B1 and must ship before links are shared.
- **6.1:** sponsored labels and the checkbox exist; only the switch and the sponsor pages are missing.
- Known limitation kept: a browser that can read but not write site storage looks signed out (F §12).
