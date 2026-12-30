# Kompas foundation

Status: implemented. This document describes the code as it is: the shared contracts that the
feature work builds on. When the code and this file disagree, fix one of them in the same PR.

Sources: `specs/plan-przebudowy.md` (the product plan; "plan §x" below), `specs/starter-architecture.md`
(tooling and repo rules) and the reports in `specs/research/`. Numbers such as 3.4 or 4.2 are plan
items that are not built yet. "The scraper slice" is the first part of item 4.2, for external scraper
sources, delivered before 3.4. Setup commands are in `docs/runbook-bootstrap.md`.

**Guiding rule:** anything that two parallel features both need, or that a feature
would need in a hot file (`convex/lib/**`, `convex/ai/**`, schema, `package.json`, `tsconfig*.json`,
`vercel.json`, `src/app/**`, `api/_lib/**`), is part of this foundation. Features fill stubs; they do
not edit hot files. "Wave 3" below means that feature work.

---

## 1. Scope

### In scope (the foundation, plan item 2.1)

- All Convex tables needed by wave 3, with fields, types, optionality and indexes (§4).
- Permission wrappers and the "no public function without a wrapper" rule (§5).
- Switches: storage, `isEnabled`, full key list with defaults, backlog semantics, admin mutation (§6).
- `/ingest` HTTP contract and the `/ingest/run` run-report contract; per-source ingest tokens (hash storage,
  CLI rotation); both routes registered; `/ingest` stores items, `/ingest/run` answers `start` and records `finish` (§7).
- Discord dispatch contract: outbox states, per-action enqueue rules, crosspost gating; delivery
  action as a stub (§8).
- E-mail + password login (Convex Auth Password, verification, reset), roles and role changes (§9).
- Shared helpers wave 3 must use: entry lifecycle, public entry DTO, visibility (incl. site-only
  rule), raw-item transitions (§10).
- Public read API names for entries (stubs) (§10.2).
- AI extraction schema + mock fixtures and variants (§10.6).
- Vercel `api/` scaffolding: typecheck, lint, routes, stubs (§11.3).
- `health` query, backend banner, AGPL source link.
- Feature list, hot files, ownership 2.1 vs 2.2 vs wave 3 (§11).

### Out of scope

- Feature behaviour of waves 3+ (UI screens, real Discord REST calls, real `/ingest` handling,
  real extraction, scrapers, MCP tools, feeds, OG, sitemap). 2.1 ships stubs with fixed names.
- `reviews` / `likes` tables: own contract PR in 4.5. Full `programs` model: 3.6 extends
  additively.
- AI model choice (0.10). Discord login (4.7). Environments, deployments, secrets, DNS (2.2).
- Wording of the StartupywPolsce.pl promo line and its community URL (plan §7.1, still open).

### Constraints

- Schema changes after 2.1 are **additive only**: new tables, new optional fields, new indexes,
  new union members. Never rename, remove or make a field required.
- Every change to a file under `convex/` regenerates `convex/_generated/` in the same commit,
  so such changes never run in parallel (`specs/starter-architecture.md` §5.1).
- No secrets in the repo or `VITE_*`. Keys live in Convex env or Vercel env.
- Tests never need network or a live model. Discord, e-mail and AI calls are stubbed.
- New dependencies are vetted and added in a contract PR, never inside a feature.
- `noUncheckedIndexedAccess` is on in every TypeScript config, `convex/` included.

---

## 2. Requirements (EARS)

**R1 Permissions**

1. WHEN a public Convex function is called THEN it SHALL run only through a wrapper from §5.1,
   which resolves the caller and enforces the minimum role before the handler runs.
2. IF the caller has no session THEN `user*`, `moderator*`, `admin*` functions SHALL throw
   `ConvexError({ code: "unauthenticated" })`.
3. IF the caller's role is below the wrapper's level THEN the function SHALL throw
   `ConvexError({ code: "forbidden" })` and SHALL NOT read or write data.
4. WHEN `npm run verify` runs AND any module exports a public query/mutation/action not built by a
   wrapper and not on the allowlist (§5.3) THEN lint or tests SHALL fail and name the export.

**R2 Switches**

1. WHEN a step runs THEN it SHALL check its switch server-side at the point of execution.
2. IF a switch has never been set THEN `isEnabled` SHALL return the default from §6.2.
3. IF `isEnabled` gets a key that is neither static nor matches a pattern THEN it SHALL throw.
4. WHEN a switch changes THEN a `switchLog` row SHALL record key, from, to, who, when and optional
   reason in the same transaction.
5. WHEN a switch with a backlog (§6.3) is turned on AND its backlog is non-empty THEN the change
   SHALL be rejected unless a backlog mode is given.
6. WHEN `api.switches.mutations.set` is called THEN only role `admin` SHALL succeed; the log's
   `by` SHALL be the caller.

**R3 Ingest**

1. WHEN `POST /ingest` arrives with a valid token and payload THEN each item SHALL be stored once
   per `(source, externalId)`; a repeat SHALL return `duplicate` without writing.
2. IF the token is missing, malformed, names an unknown source or a source without a token, or does
   not match that source's stored hash THEN the response SHALL be 401 and nothing SHALL be stored.
3. IF `ingest.source:<key>` is off THEN the response SHALL be 202 `ignored` and nothing stored.
4. WHEN any item is stored from any adapter THEN its text SHALL be stored as received: there is no
   server-side personal-data scrub (D25); the WhatsApp sender strips sender identity itself (§7).
5. WHEN `POST /ingest/run` `start` arrives from a `scraper` source THEN the response SHALL say whether
   its three switches are on and nothing SHALL be written; `finish` SHALL record the run (§7).
6. A source's plaintext ingest token SHALL never be stored or logged by Kompas; only its SHA-256
   hash (`sources.ingestTokenHash`) is kept. WHEN a token is rotated THEN the previous token SHALL
   fail with 401 from that moment (D16).

**R4 Discord dispatch**

1. WHEN an entry lifecycle helper (§10.1) changes an entry THEN it SHALL enqueue the matching outbox
   action (§8.2) and schedule delivery in the same transaction.
2. IF `discord` or the target channel's switch is off THEN the row SHALL be stored `paused` and
   nothing scheduled.
3. IF the entry has `noCrosspost` or is site-only (D22), OR the channel has no route allowing crosspost, OR
   `discord.crosspost:<channelId>` is off THEN `crosspost` SHALL NOT be enqueued; delivery SHALL
   re-check before calling Discord.
4. IF a `create` resolves no route THEN nothing SHALL be enqueued and the result SHALL be `no_route`.
5. WHEN a `pending` or `paused` row exists for the same `(entryId, action)` THEN no second row SHALL be
   created; an `update` SHALL fold into a `pending`/`paused` `create`.
6. IF sponsoring is off AND the entry is sponsored THEN `create`/`update`/`pin`/`crosspost`/`remind`
   SHALL NOT be enqueued; `unpin`/`archive`/`delete` SHALL still be enqueued. Turning `sponsoring`
   off SHALL NOT enqueue anything: sponsored messages already on Discord stay (D32, a deliberate
   exception to "hidden everywhere").
7. WHEN `archive` or `delete` targets an entry whose `create` is still `pending`/`paused` THEN that
   `create` SHALL become `skipped` and nothing SHALL be posted. `unpin` SHALL never cancel a `create`.
8. An edit SHALL never move an existing post to another channel.
9. WHEN an archived entry is restored THEN a `create` SHALL be enqueued (it becomes `update` if a main
   post exists), any `pending`/`paused` `archive` rows SHALL become `skipped`, `unpin` rows SHALL be
   kept, and IF an `archive` row was skipped OR the main post is `pinned` THEN `unpin` SHALL be
   enqueued (a restored entry is never featured: archive cleared `featuredUntil`).
10. WHEN a `create` is delivered AND the entry is featured at that moment THEN `deliver` SHALL enqueue
    `pin` (as well as `crosspost` when allowed).
11. Delivery SHALL be order-independent: `update`/`archive` render the entry's current state and
    `pin`/`unpin` apply the current `featuredUntil` (§8.4 desired-state rule).

**R5 Accounts**

1. WHEN a person signs up THEN the account SHALL become usable only after the e-mailed code is
   confirmed.
2. WHEN a person requests a password reset THEN the password SHALL change only with a valid code.
3. WHEN a user row is created THEN a `profiles` row with role `user` SHALL be created in the same
   transaction.
4. IF `registration` is off THEN a new sign-up SHALL be rejected; existing users SHALL still sign in.
5. WHEN an admin calls `api.accounts.mutations.setRole` THEN the role SHALL change and a `roleLog`
   row SHALL be written; IF it would leave zero admins THEN it SHALL throw `conflict`.

**R6 Health and source**

1. WHEN the frontend is online THEN it SHALL call `api.health.queries.ping` and show a visible
   "backend unreachable" banner if no answer comes within 10 s.
2. Every page SHALL show a "Kod źródłowy" link to the public repository (AGPL-3.0 §13).

**R7 Public reads**

1. Public read functions SHALL return only `PublicEntry` objects built by `toPublicEntry`, never raw
   documents.
2. Listing functions SHALL return only listed entries (§10.3); `getBySlug` SHALL also return
   archived entries (flagged), never `pending`, `rejected`, `withdrawn` or merged ones.
3. IF a public read function is called without `includeSiteOnly: true` THEN it SHALL NOT return an
   entry for which `isSiteOnly` holds (§10.3, D22).
4. MCP, the landing widget, RSS/iCal, OG and `sitemap.xml` SHALL never pass `includeSiteOnly: true`;
   only the Kompas SPA does, so the sitemap excludes site-only news (a product decision). OG SHALL
   return the generic Kompas card when `getBySlug` returns `null`.

---

## 3. Decisions (one line of why each)

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Why                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Full fields for all wave-3 tables; `programs` minimal; `reviews`/`likes` deferred to 4.5.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Wave 3 runs in parallel without new contracts; we don't guess the review model.                                                                                                                                                                                                                                                                                           |
| D2  | One ingest core, three adapters: `/ingest` for external senders, form via `userMutation`, scrapers via `internal.ingest.mutations.ingestBatch`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | A browser form cannot hold the token; scrapers already run in Convex.                                                                                                                                                                                                                                                                                                     |
| D3  | Switches are the only on/off store; `sources.enabled` dropped; pattern keys per source/channel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | One store, one history.                                                                                                                                                                                                                                                                                                                                                   |
| D4  | `discord` defaults to off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Fresh deployments must not post before the bot and routes are configured.                                                                                                                                                                                                                                                                                                 |
| D5  | `registration` defaults to off; first admins bootstrapped via CLI.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Plan 3.8: terms/policy before open registration.                                                                                                                                                                                                                                                                                                                          |
| D6  | No public mutations or actions; the form needs a signed-in user.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Every write attributable and rate-limited per user.                                                                                                                                                                                                                                                                                                                       |
| D7  | Wrappers built on `convex-helpers`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Template: vetted library over hand-written generic code.                                                                                                                                                                                                                                                                                                                  |
| D8  | `EMAIL_PROVIDER` = `log` (default) / `resend` via `fetch`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | No account or dependency needed for dev/tests.                                                                                                                                                                                                                                                                                                                            |
| D9  | No automatic Discord threads; `discordPosts.threadId` reserved.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Clean feed, minimal bot permissions; additive later.                                                                                                                                                                                                                                                                                                                      |
| D10 | Health: `ping` query + banner (2.1) + post-deploy check (2.2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | The team must see an unreachable backend.                                                                                                                                                                                                                                                                                                                                 |
| D11 | Keep `specs/starter-architecture.md` with a status line; delete `specs/implementation-plan.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Tooling doc still accurate; obsolete plan misleads agents.                                                                                                                                                                                                                                                                                                                |
| D12 | 2.1 ships as one PR, hot-files acknowledgement ticked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Nearly every file is hot; review replaces small PRs.                                                                                                                                                                                                                                                                                                                      |
| D13 | `rawItems.state` + `discarded`; outbox status + `skipped`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Needed by pre-filter and "skip backlog"; keeps an audit trail.                                                                                                                                                                                                                                                                                                            |
| D14 | Stage values `idea`, `mvp`, `traction`, `scale`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Filters and "Co dalej?" need a closed list.                                                                                                                                                                                                                                                                                                                               |
| D15 | "Zgłoś wpis" form owned by 3.4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | It is an ingest adapter.                                                                                                                                                                                                                                                                                                                                                  |
| D16 | **One ingest token per external source**: token `kki.<sourceKey>.<secret>` (secret = 32 bytes from `crypto.getRandomValues`, base64url, 43 chars); only its SHA-256 hex is stored in `sources.ingestTokenHash`, compared in constant time; created/rotated by CLI `sources/cli:rotateIngestToken` (plaintext printed once), revoked by `sources/cli:revokeIngestToken`. A source may use `/ingest` iff it has a hash **and** its kind is `whatsapp` or `scraper`. Only those external HTTP senders get a token; `getIngestTokenHash` returns `null` for `manual` and `form` even if a hash is stored, and `setIngestTokenHash` throws `invalid` for them (the form has its own path with `submittedBy`, D29 rate limit and `submitForm`). The source key must be able to appear in a token (`[a-z0-9-]+`), else `invalid`. No shared `INGEST_TOKEN`.                                                                                                                                                                                                                      | A leak is limited to one source. Unsalted SHA-256 is enough for a 256-bit random secret (no dictionary to attack). The key in the token lets the handler load one hash and authenticate before reading the body. CLI, not admin UI: there are no public actions (D6) and a CSPRNG token needs an action; an admin-UI rotation can be added later as an additive contract. |
| D17 | Convex Auth Password; 8-digit codes valid 15 min; password ≥ 10 chars, no composition rules.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Plan §4.7; NIST 800-63B.                                                                                                                                                                                                                                                                                                                                                  |
| D18 | Timestamps: ms since epoch UTC; display in `Europe/Warsaw`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | One convention everywhere.                                                                                                                                                                                                                                                                                                                                                |
| D19 | `sources` referenced by `sourceKey` (string); other references by `v.id`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Stable across deployments, readable.                                                                                                                                                                                                                                                                                                                                      |
| D20 | Crons, HTTP routes and auth config registered once in hot files by 2.1, pointing at stubs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Wave 3 never edits those files.                                                                                                                                                                                                                                                                                                                                           |
| D21 | Landing, MCP, OG, feeds and sitemap read Convex via `ConvexHttpClient` / HTTP query API against the §10.2 public queries; no extra routes in `convex/http.ts`. Feeds, sitemap, OG and MCP are Vercel functions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Keeps `http.ts` stable; one visibility gate.                                                                                                                                                                                                                                                                                                                              |
| D22 | **StartupywPolsce.pl news are site-only**. An entry is _site-only_ iff `type: news` and some contributing source (`sourceKey` ∪ `attributionSourceKeys`) has `sources.newsSiteOnly: true` (a merged news entry with any SwP contributor is site-only, like `noCrosspost`) (seeded true only for `startupywpolsce-wa`). Site-only entries appear only on the Kompas site and on Discord (never crossposted: `noCrosspost` follows the source). Public read queries drop them unless called with `includeSiteOnly: true`, which only the SPA passes; MCP, landing widget, RSS/iCal and OG never pass it, so OG shows the generic Kompas card. A moderator's type change away from `news` (e.g. → `dofinansowanie`) makes the entry normal at once and it appears everywhere; attribution and `noCrosspost` stay. News from other sources is unrestricted. `PublicEntry.siteOnly` exposes the result. This is a publication rule for Kompas-run surfaces, not access control (the SPA shows these entries publicly).                                                         | **Derived rule** (computed from `type` + a per-source flag at read time), not a stored entry flag: a type change needs no extra write to keep a flag in sync, sources are already read live (D26), and the schema gains one source field, so it stays additive.                                                                                                           |
| D23 | **Withdrawn entries get a new status `withdrawn`** (distinct from `rejected` = never published), with `withdrawReason`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Moderation history and stats must tell "never good" from "pulled after publication".                                                                                                                                                                                                                                                                                      |
| D24 | **Branch and issue naming:** one GitHub issue per piece of work; branch `feat/<n>-<slug>`; PR body `Closes #<n>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `CLAUDE.md` rule; exceptions erode it.                                                                                                                                                                                                                                                                                                                                    |
| D25 | **No server-side personal-data scrub**. The WhatsApp worker still strips sender names/numbers before sending (§7). **Known limitation:** form and scraper text, including any names, e-mail addresses and phone numbers in it, reaches storage and the AI provider unchanged, so plan §6.5 ("dane osobowe usuwane przed modelem") does not hold for those sources. The privacy policy (0.7) and a DPA with the AI provider must cover this (§10.7). Retention of `rawItems.text` (unscrubbed, kept until `eraseRawItem` is run on request, `discarded` items included) is an input to the privacy policy (0.7) and is not decided in 2.1.                                                                                                                                                                                                                                                                                                                                                                                                                                 | Product decision: organiser contact details stay usable and there is no scrub code to own; the GDPR/RODO risk moves to policy and contract.                                                                                                                                                                                                                               |
| D26 | Attribution is **read live** from `sources` by the entry's `attributionSourceKeys`, not copied at insert.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | The SwP URL (§7.1) is undecided; entries ingested now must show it once it is set.                                                                                                                                                                                                                                                                                        |
| D27 | An edit never moves an existing Discord post; a type/override change affects only future `create`s. Moving = withdraw + republish by a moderator.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Moving silently deletes discussion and pins; rare enough to stay manual.                                                                                                                                                                                                                                                                                                  |
| D28 | `searchText` field + Convex search index on `entries` for MCP `search_opportunities` and site search.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Search index is schema; must land in 2.1.                                                                                                                                                                                                                                                                                                                                 |
| D29 | Form rate limit via `rawItems.by_submittedBy` index (count in the last 24 h); no extra table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Enough for 10/day per user.                                                                                                                                                                                                                                                                                                                                               |
| D30 | Vercel functions use Web-standard handlers (`export function GET(request: Request): Response`); no `@vercel/node`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | No extra dependency.                                                                                                                                                                                                                                                                                                                                                      |
| D31 | §14 lists the shared names; a name that is not there is added in a contract PR (plan §8).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | One source, no drift.                                                                                                                                                                                                                                                                                                                                                     |
| D32 | **Sponsoring off stops new sponsored output; Discord posts already sent stay**. While `sponsoring` is off: `insertEntry`/`patchEntry` refuse `sponsored:true`, `enqueueDiscord` refuses `create`/`update`/`pin`/`crosspost`/`remind` for sponsored entries (R4.6), and the site, MCP and feeds hide sponsored entries (§10.3). Turning it off enqueues nothing; messages already on Discord stay (teardown actions `unpin`/`archive`/`delete` still work). **Deliberate exception** to plan §4.11 "ukryte wszędzie": Discord is the one place where already-posted sponsored entries remain visible. No sponsored entry can exist before 6.1 (off is the default). Consequence: while off, `getBySlug` returns `null` for a sponsored entry, so the link in a kept Discord post opens an unavailable-entry page (6.1 makes it a neutral "wpis niedostępny" page), and moderator edits (`update` refused) no longer reach that post. **Switching `sponsoring` back on:** deferred to 6.1; in wave 2 nothing is sent automatically, and stale kept posts are not refreshed. | Simplest; no delete/re-create cycle, so pins, reactions and replies survive.                                                                                                                                                                                                                                                                                              |
| D33 | `entries.sortAt` is an ordering key that depends on the entry type (§4.2), never a date to display; maintained by the lifecycle helpers, indexed `by_status_sortAt`; `list` paginates on it by default (`sort: "date"`), `order` asc or desc.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | A paginated Convex query follows one index; a combined sort key needs its own field.                                                                                                                                                                                                                                                                                      |
| D34 | Backlog handling (§6.3) runs in self-rescheduling internal batches of 100 rows (50 raw items), not inside `setSwitch`'s transaction.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Convex caps scheduled functions and reads/writes per mutation; a week-long `ai` outage must still be recoverable.                                                                                                                                                                                                                                                         |
| D35 | OG crawler rewrite matches only link-preview bots (Facebook, LinkedIn, X/Twitter, Slack, Discord, WhatsApp, Telegram), never search engines.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Search engines index the SPA page; no cloaking risk.                                                                                                                                                                                                                                                                                                                      |

### Plan ↔ template conflicts (surfaced, not silently resolved)

1. **Hot-file PRs** vs one PR per item → D12.
2. **Authentication:** template ships without auth; the foundation adds Convex Auth.
3. **Hot-files list incomplete:** `convex/http.ts`, `convex/auth.ts`, `convex/auth.config.ts`,
   `convex/crons.ts`, `api/_lib/**`, `tsconfig.api.json` (matched by `tsconfig*.json` already)
   — added to `.github/hot-files.txt`.
4. **Plan §2 "one `/ingest` for all"** vs "no secrets in the frontend" → D2.
5. **`VITE_CONVEX_URL` never set in Vercel env** (template §10.2), but Vercel functions need the URL
   at runtime → separate `CONVEX_URL`.
6. **Feature list:** 2.1 adds `accounts` and `health`; MCP, OG, feeds, sitemap live in `api/`.
7. **Branch naming** `feat/<n>-<slug>` + `Closes #<n>` → D24.
8. **AGPL §13** (network use must offer source) has no counterpart in the MIT template → R6.2.

---

## 4. Data model

`?` = optional. Enums are string literal unions. "Owner" = the `convex/<feature>/tables.ts` declaring
the table. `convex/schema.ts` spreads every feature's tables plus `authTables`.

### 4.1 Shared enums (`convex/lib/enums.ts`: validator `xxxValidator` + TS type `Xxx`)

| Name               | Values                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EntryType`        | `dofinansowanie`, `konkurs`, `hackathon`, `szkolenie`, `event`, `news`, `ogloszenie`                                                                       |
| `EntryStatus`      | `pending`, `published`, `rejected`, `archived`, `withdrawn`                                                                                                |
| `ArchiveReason`    | `expired`, `cancelled`, `manual`                                                                                                                           |
| `WithdrawReason`   | `error`, `spam`, `legal`, `duplicate`                                                                                                                      |
| `Stage`            | `idea`, `mvp`, `traction`, `scale`                                                                                                                         |
| `Cost`             | `free`, `subsidised`, `paid`                                                                                                                               |
| `Role`             | `user`, `moderator`, `admin` (order = privilege)                                                                                                           |
| `SourceKind`       | `manual`, `form`, `whatsapp`, `scraper`                                                                                                                    |
| `RawItemState`     | `waiting_ai`, `processed`, `manual`, `discarded`                                                                                                           |
| `SuggestedField`   | `type`, `title`, `summary`, `organizer`, `location`, `url`, `amountText`, `isOnline`, `tags`, `stages`, `amountMaxPln`, `cost`, `start`, `end`, `deadline` |
| `DoubtReason`      | `unsure`, `year_added`, `not_in_source`, `shortened`, `conflict`                                                                                           |
| `DiscardReason`    | `prefilter`, `irrelevant`, `dismissed`                                                                                                                     |
| `ChannelKind`      | `text`, `announcement`                                                                                                                                     |
| `PingPolicy`       | `never`, `new`, `featured`                                                                                                                                 |
| `OutboxAction`     | `create`, `update`, `pin`, `unpin`, `crosspost`, `remind`, `archive`, `delete`                                                                             |
| `OutboxStatus`     | `pending`, `paused`, `sent`, `failed`, `needs_review`, `skipped`                                                                                           |
| `PostKind`         | `main`, `reminder`                                                                                                                                         |
| `ProgramKind`      | `incubator`, `accelerator`, `hackathon`, `mentoring`, `other`                                                                                              |
| `ModerationAction` | `create`, `edit`, `publish`, `restore`, `reject`, `archive`, `withdraw`, `merge`, `feature`, `unfeature`, `dismiss`, `reopen`                              |

### 4.2 `entries` (owner `convex/entries/tables.ts`)

| Field                            | Type              | Notes                                                                                                                                                                                                                                                                               |
| -------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slug`                           | string            | Unique; immutable once `publishedAt` is set.                                                                                                                                                                                                                                        |
| `type`                           | `EntryType`       |                                                                                                                                                                                                                                                                                     |
| `title`                          | string            | Meant to be ≤ 200 chars; not checked by any helper or schema.                                                                                                                                                                                                                       |
| `summary`                        | string            | Meant to be ≤ 400 chars; not checked by any helper or schema.                                                                                                                                                                                                                       |
| `body`                           | string?           |                                                                                                                                                                                                                                                                                     |
| `organizer`, `location`          | string?           |                                                                                                                                                                                                                                                                                     |
| `isOnline`                       | boolean?          |                                                                                                                                                                                                                                                                                     |
| `url`                            | string?           | Organizer link. Meant to be https, but no helper or schema checks it: the code that writes it must.                                                                                                                                                                                 |
| `tags`                           | string[]          | Trimmed, lower-cased (`pl`), empty and repeated ones dropped.                                                                                                                                                                                                                       |
| `stages`                         | `Stage`[]?        |                                                                                                                                                                                                                                                                                     |
| `amountText`                     | string?           |                                                                                                                                                                                                                                                                                     |
| `amountMaxPln`                   | number?           |                                                                                                                                                                                                                                                                                     |
| `cost`                           | `Cost`?           | Routing of `szkolenie` (§8.3).                                                                                                                                                                                                                                                      |
| `startsAt`, `endsAt`, `deadline` | number?           |                                                                                                                                                                                                                                                                                     |
| `status`                         | `EntryStatus`     | Transitions only via §10.1 helpers.                                                                                                                                                                                                                                                 |
| `publishedAt`                    | number?           | First publication.                                                                                                                                                                                                                                                                  |
| `archiveReason`                  | `ArchiveReason`?  | Set iff `status: archived`.                                                                                                                                                                                                                                                         |
| `withdrawReason`                 | `WithdrawReason`? | Set iff `status: withdrawn`.                                                                                                                                                                                                                                                        |
| `featuredUntil`                  | number?           | Only while `published`.                                                                                                                                                                                                                                                             |
| `sponsored`                      | boolean           |                                                                                                                                                                                                                                                                                     |
| `sourceKey`                      | string            | Origin source.                                                                                                                                                                                                                                                                      |
| `sourceRef`                      | string?           |                                                                                                                                                                                                                                                                                     |
| `attributionSourceKeys`          | string[]          | Sources whose attribution/promo must be shown (D26). `insertEntry` sets `[sourceKey]` when that source has attribution; `mergeEntry` unions. Never shrinks.                                                                                                                         |
| `noCrosspost`                    | boolean           | OR of all contributing sources' `noCrosspost` (insert + merge); a moderator may set it true; never set false while any key in `attributionSourceKeys` or `sourceKey` has `noCrosspost`.                                                                                             |
| `rawItemId`                      | `Id<"rawItems">`? |                                                                                                                                                                                                                                                                                     |
| `programId`                      | `Id<"programs">`? |                                                                                                                                                                                                                                                                                     |
| `discordChannelOverride`         | string?           | Affects only future `create` (D27).                                                                                                                                                                                                                                                 |
| `discordPing`                    | boolean           |                                                                                                                                                                                                                                                                                     |
| `mergedInto`                     | `Id<"entries">`?  |                                                                                                                                                                                                                                                                                     |
| `searchText`                     | string            | Lower-cased title + summary + organizer + tags, followed by the form without diacritics of each word that has them ("lodz" finds "Łódź"); maintained by helpers (D28).                                                                                                              |
| `sortAt`                         | number            | Computed by `sortAtOf` (`entryDates.ts`, §10.9), recomputed by `insertEntry`, `patchEntry`, `publishEntry` (D33). Events: `startsAt ?? deadline ?? endsAt`; calls: `deadline ?? endsAt`; undated: `1e14 − (publishedAt ?? createdAt)`; `news`: `2e14 − (publishedAt ?? createdAt)`. |
| `createdBy`                      | `Id<"users">`?    |                                                                                                                                                                                                                                                                                     |
| `updatedAt`                      | number            |                                                                                                                                                                                                                                                                                     |

Indexes: `by_slug [slug]`, `by_status_type [status, type]`, `by_status_deadline [status, deadline]`,
`by_status_startsAt [status, startsAt]`, `by_status_publishedAt [status, publishedAt]`,
`by_status_sortAt [status, sortAt]`,
`by_status_featuredUntil [status, featuredUntil]`, `by_rawItem [rawItemId]`,
`by_source_ref [sourceKey, sourceRef]`.
Search index: `search_text` on `searchText`, filter fields `status`, `type`.

### 4.3 `rawItems` (owner `convex/ingest/tables.ts`)

| Field                 | Type                                                                                                                                                                                                                     | Notes                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sourceKey`           | string                                                                                                                                                                                                                   |                                                                                                                                                                                                                                                                                                                                             |
| `externalId`          | string                                                                                                                                                                                                                   | Dedup key with `sourceKey`.                                                                                                                                                                                                                                                                                                                 |
| `text`                | string                                                                                                                                                                                                                   | As received, not scrubbed (R3.4, D25); ≤ 20 000 chars. `eraseRawItem` (scraper slice) replaces it with the fixed marker `[usunięto na prośbę źródła]`.                                                                                                                                                                                      |
| `url`                 | string?                                                                                                                                                                                                                  |                                                                                                                                                                                                                                                                                                                                             |
| `postedAt`            | number?                                                                                                                                                                                                                  |                                                                                                                                                                                                                                                                                                                                             |
| `receivedAt`          | number                                                                                                                                                                                                                   |                                                                                                                                                                                                                                                                                                                                             |
| `contentHash`         | string                                                                                                                                                                                                                   | SHA-256 hex of normalised text; cross-source hint only. `eraseRawItem` (scraper slice) replaces it with `erased`.                                                                                                                                                                                                                           |
| `state`               | `RawItemState`                                                                                                                                                                                                           | Transitions only via `transitionRawItem` (§10.5).                                                                                                                                                                                                                                                                                           |
| `discardReason`       | `DiscardReason`?                                                                                                                                                                                                         | Set iff `state: discarded`.                                                                                                                                                                                                                                                                                                                 |
| `extraction`          | union, optional: `{ ok: true; provider: string; model: string; relevant: boolean; confidence: number; processedAt: number }` \| `{ ok: false; provider: string; model: string; errorCode: string; processedAt: number }` | `errorCode` = an `AIProviderError` code (`config`, `timeout`, `unavailable`, `auth`, `rate_limited`, `bad_response`) or `internal`, `lost`, `daily_limit`. `provider` and `model` are `"none"` when no model was reached. `internal`, `lost`, `daily_limit` and `"none"` are written from PR B1 on, see [ai-form-fill.md](ai-form-fill.md). |
| `suggestion`          | object?                                                                                                                                                                                                                  | What the model found: `{ fields, doubts }`, shape in [ai-form-fill.md](ai-form-fill.md) §3.3. Stored only together with `extraction.ok: true`. Nothing writes it before PR B1 of that spec, and from that PR on `eraseRawItem` removes it.                                                                                                  |
| `extractionStartedAt` | number?                                                                                                                                                                                                                  | Set by `claimRawItem`, cleared on `manual` → `waiting_ai` (§10.5).                                                                                                                                                                                                                                                                          |
| `entryId`             | `Id<"entries">`?                                                                                                                                                                                                         | Set iff `state: processed`.                                                                                                                                                                                                                                                                                                                 |
| `submittedBy`         | `Id<"users">`?                                                                                                                                                                                                           | Form submissions.                                                                                                                                                                                                                                                                                                                           |

Indexes: `by_source_externalId [sourceKey, externalId]`, `by_state [state, receivedAt]`,
`by_contentHash [contentHash]`, `by_submittedBy [submittedBy, receivedAt]` (D29).

### 4.4 `sources` (owner `convex/sources/tables.ts`)

| Field                                          | Type                              | Notes                                                                                                                                                                                                                  |
| ---------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`                                          | string                            | Unique, `[a-z0-9-]+`.                                                                                                                                                                                                  |
| `name`                                         | string                            |                                                                                                                                                                                                                        |
| `kind`                                         | `SourceKind`                      |                                                                                                                                                                                                                        |
| `ingestTokenHash`                              | string?                           | SHA-256 hex (64 chars) of the source's ingest token (D16). Absent = the source cannot use `/ingest`. Written only by `sources/cli`; never returned by a public function.                                               |
| `ingestTokenRotatedAt`                         | number?                           | Set with `ingestTokenHash`.                                                                                                                                                                                            |
| `noCrosspost`                                  | boolean                           |                                                                                                                                                                                                                        |
| `newsSiteOnly`                                 | boolean                           | Its `news` entries are site-only (D22). `mergeEntry` carries the dup's `sourceKey` into `attributionSourceKeys` when the source has `attribution`, this flag or `noCrosspost`, so both flags work without attribution. |
| `attribution`                                  | `{ name: string; url?: string }`? | Read live (D26).                                                                                                                                                                                                       |
| `promoLine`                                    | string?                           | Shown while `promo.source:<key>` is on.                                                                                                                                                                                |
| `lastRunAt`, `lastItemCount`, `lastNonEmptyAt` | number?                           | Scrapers.                                                                                                                                                                                                              |
| `lastError`                                    | string?                           |                                                                                                                                                                                                                        |
| `lastOkAt`                                     | number?                           | Last run that found entries and reported no error. Main input to the stale-source check; written by the scraper slice.                                                                                                 |
| `healthAlertedAt`                              | number?                           | When the last stale-source alert was started; cleared by an error-free non-empty run. Written by the scraper slice.                                                                                                    |

Index `by_key [key]`. Seeded: `manual`, `form` (both `noCrosspost: false`,
`newsSiteOnly: false`), `startupywpolsce-wa` (kind `whatsapp`, `noCrosspost: true`,
`newsSiteOnly: true`, attribution name "StartupywPolsce.pl", no URL yet). The seed never writes
`ingestTokenHash`/`ingestTokenRotatedAt`; the SwP token is created with `sources/cli:rotateIngestToken`
(`docs/runbook-bootstrap.md`). The seed is meant to run on every deployment: `deploy.yml` after each
production deploy (2.2), `npm run seed` in lanes. It only inserts missing sources and never touches an
existing row, so **changing a default of an existing source needs a migration**. Source keys must be
unique: helpers read them with `.unique()`.

### 4.5 `programs` (owner `convex/programs/tables.ts`, minimal)

`name: string`, `slug: string`, `kind: ProgramKind`, `url?: string`. Index `by_slug [slug]`.

### 4.6 Discord tables (owner `convex/discord/tables.ts`)

**`discordRoutes`**: `entryType: EntryType`, `tag?: string`, `channelId: string`,
`channelName: string`, `channelKind: ChannelKind`, `pingRoleId?: string`, `pingPolicy: PingPolicy`,
`crosspost: boolean`. Indexes `by_type_tag [entryType, tag]`, `by_channel [channelId]`.

**`discordPosts`**: `entryId`, `kind: PostKind`, `channelId: string`, `messageId: string`,
`threadId?: string`, `contentHash: string`, `pinned: boolean`,
`crosspostedAt?`, `remindedAt?`, `archivedAt?`, `deletedAt?` (numbers). Indexes
`by_entry_kind [entryId, kind]` (≤ 1 row per pair), `by_message [messageId]`.

**`discordOutbox`**

| Field                                      | Type                                                                                                                     | Notes                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `entryId`                                  | `Id<"entries">`                                                                                                          |                         |
| `action`                                   | `OutboxAction`                                                                                                           |                         |
| `channelId`                                | string                                                                                                                   | §8.4 per action group.  |
| `status`                                   | `OutboxStatus`                                                                                                           |                         |
| `nonce`                                    | string                                                                                                                   | 20 chars `[a-z0-9]`.    |
| `attempts`                                 | number                                                                                                                   |                         |
| `nextAttemptAt`, `lastAttemptAt`, `sentAt` | number?                                                                                                                  |                         |
| `lastError`                                | string?                                                                                                                  | ≤ 500 chars, no tokens. |
| `skipReason`                               | `"backlog_skipped" \| "cancelled_by_teardown" \| "cancelled_by_restore" \| "superseded_by_delete" \| "recheck_refused"`? | With `skipped`.         |
| `suppressNotifications`                    | boolean?                                                                                                                 |                         |
| `scheduledFunctionId`                      | `Id<"_scheduled_functions">`?                                                                                            |                         |

Indexes: `by_entry_action_status [entryId, action, status]`, `by_entry_status [entryId, status]`,
`by_status_nextAttempt [status, nextAttemptAt]`, `by_channel_status [channelId, status]`.

### 4.7 Switch tables (owner `convex/switches/tables.ts`)

**`switches`**: `key`, `enabled`, `updatedAt`, `updatedBy?: Id<"users">`. Index `by_key`.
**`switchLog`**: `key`, `from`, `to`, `at`, `by?: Id<"users">`, `reason?`,
`backlog?: "process" | "onlyNew" | "send" | "skip"`, `backlogCount?`. Indexes `by_at`, `by_key_at`.

### 4.8 Account tables (owner `convex/accounts/tables.ts`)

**`profiles`**: `userId: Id<"users">`, `role: Role`, `displayName?`, `discordUserId?` (4.7).
Indexes `by_userId`, `by_role`.
**`roleLog`**: `userId`, `from: Role`, `to: Role`, `at`, `by?: Id<"users">` (absent = CLI).
Index `by_userId_at [userId, at]`.

### 4.9 Moderation log (owner `convex/moderation/tables.ts`)

**`moderationLog`**: `action: ModerationAction`, `at`, `by?: Id<"users">` (absent = cron or CLI),
`entryId?: Id<"entries">`, `rawItemId?: Id<"rawItems">` (at least one of the two is set), `reason?`
(the archive or withdraw reason value), `fields?: string[]` (`edit` only: names of changed fields),
`relatedEntryId?: Id<"entries">` (`merge` only: the other entry). Indexes `by_entry_at [entryId, at]`,
`by_rawItem_at [rawItemId, at]`. It never holds entry text, names or e-mails.

---

## 5. Permission wrappers

### 5.1 Builders (`convex/lib/functions.ts`)

| Export                                | Kind             | Who may call       | `ctx.viewer`     |
| ------------------------------------- | ---------------- | ------------------ | ---------------- |
| `publicQuery`                         | query            | anyone             | `Viewer \| null` |
| `userQuery`, `userMutation`           | query / mutation | role ≥ `user`      | `Viewer`         |
| `moderatorQuery`, `moderatorMutation` | query / mutation | role ≥ `moderator` | `Viewer`         |
| `adminQuery`, `adminMutation`         | query / mutation | `admin`            | `Viewer`         |

`type Viewer = { userId: Id<"users">; profileId: Id<"profiles">; role: Role }`, resolved via
`getAuthUserId(ctx)` → `profiles.by_userId`; signed in without a profile = unauthenticated.
No public mutation/action builders (D6). Internal builders are used directly.
`ctx.viewer` is read on every call, so a role change applies at once. An access token issued before a
sign-out or password reset keeps working until it expires (up to 1 h). New JWT keys reject old access
tokens (after about a minute) but do **not** end sessions; deleting `authSessions` rows does
(`docs/runbook-bootstrap.md` §6).

### 5.2 Errors (`convex/lib/errors.ts`)

`AppErrorCode = "unauthenticated" | "forbidden" | "switch_off" | "not_found" | "invalid" | "conflict" | "rate_limited"`;
`appError(code, message?)` throws `ConvexError<{ code; message? }>`.

### 5.3 Enforcement

1. **ESLint** `no-restricted-imports`: `query`, `mutation`, `action` from `**/_generated/server` (with
   or without `.js`) only in `convex/lib/functions.ts`; `httpAction` only in `convex/http.ts` and
   `convex/*/httpHandler.ts`. The generic builders from `convex/server` (`queryGeneric`,
   `mutationGeneric`, `actionGeneric`, `httpActionGeneric`) are banned the same way, except in test files.
2. **Coverage test** `convex/lib/wrapperCoverage.test.ts`: every registered public function
   (`isPublic`) in non-test modules must be wrapper output (`isWrapped`, a module-level `WeakSet`),
   and HTTP actions (`isHttp`) may be exported only by `http.ts` and `*/httpHandler.ts`. Allowlist:
   `auth.signIn`, `auth.signOut`, `auth.isAuthenticated`, `http.default`.

---

## 6. Switches

### 6.1 API (`convex/lib/switches.ts`)

`isEnabled(ctx, key)`, `assertEnabled(ctx, key)`, `setSwitch(ctx, { key, enabled, by?, reason?, backlog? }) → { backlogCount }`
(validates, enforces R2.5, writes both tables, applies §6.3; no-op = no log row),
`backlogCount(ctx, key)`, `type BacklogMode`, `SWITCH_DEFAULTS`, `SWITCH_PATTERNS`, `isValidSwitchKey`.
Callers: `api.switches.mutations.set` (adminMutation, `by` = viewer, R2.6), `internal.switches.cli.set`
(CLI bootstrap), `internal.switches.queries.get` (for actions). An unknown key → `invalid`. A backlog
mode that does not fit the key, or given while turning a switch off → `invalid`. Turning a switch on
with a non-empty backlog and no mode → `conflict`.
Source ids in pattern keys match `[a-z0-9-]+`; channel ids are digits only.

### 6.2 Keys and defaults

| Key                             | Default | Checked by                                                                                                                                           | Backlog modes                                                                                                              |
| ------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `scraping`                      | on      | scraper cron (4.2); also `ingestRaw` for `scraper` sources and `POST /ingest/run` `start`                                                            | none                                                                                                                       |
| `scraping.source:<sourceKey>`   | on      | scraper cron (4.2); also `ingestRaw` for `scraper` sources and `POST /ingest/run` `start`                                                            | none                                                                                                                       |
| `ingest.source:<sourceKey>`     | on      | `ingestRaw` (scraper slice), `POST /ingest/run` `start`                                                                                              | none (lost by design)                                                                                                      |
| `promo.source:<sourceKey>`      | on      | `toPublicEntry`, Discord render                                                                                                                      | none; attribution always stays                                                                                             |
| `ai`                            | on      | `ingestRaw` scheduling (scraper slice), `extract` (stub); from PR B1 of [ai-form-fill.md](ai-form-fill.md) on `start` checks it instead (§4.1 there) | `process` / `onlyNew`                                                                                                      |
| `discord`                       | **off** | `enqueueDiscord`, `deliver`                                                                                                                          | `send` / `skip`                                                                                                            |
| `discord.channel:<channelId>`   | on      | same                                                                                                                                                 | `send` / `skip`                                                                                                            |
| `discord.crosspost:<channelId>` | on      | same, `crosspost` rows only                                                                                                                          | `send` / `skip`                                                                                                            |
| `sponsoring`                    | **off** | visibility (§10.3), enqueue, `insertEntry`, `patchEntry`                                                                                             | none; off stops new sponsored entries/posts and hides them on site/MCP/feeds, but deletes nothing already on Discord (D32) |
| `reminders`                     | on      | reminders (4.6)                                                                                                                                      | none                                                                                                                       |
| `digest`                        | on      | digest (5.4)                                                                                                                                         | none                                                                                                                       |
| `mcp`                           | on      | `api/mcp.ts` (3.5)                                                                                                                                   | none                                                                                                                       |
| `submitForm`                    | on      | form mutation (3.4)                                                                                                                                  | none                                                                                                                       |
| `registration`                  | **off** | auth callback                                                                                                                                        | none                                                                                                                       |

### 6.3 Backlog semantics (plan §4.11)

Execution (D34): `setSwitch` writes `switches` + `switchLog` (with the backlog count) and schedules
`internal.switches.backlog.processBatch({ key, mode, cursor? })`, which handles ≤ 100 rows per run
(≤ 50 `rawItems` for `ai`) and reschedules itself until the scope is done. It returns `continued`, `done`, `stopped` or
`stalled` (a run made no progress; logged).

- The cursor starts as the id of the `switchLog` row of the change. Only the chain started by the
  **newest** log row of that key may act, so on→off→on cannot leave two chains on the same key.
- `backlogCount` reads at most 1000 outbox rows (`discord*`) or 200 `rawItems` (`ai`), also when it
  filters them, so a result equal to the cap means "1000+" or "200+" and `setSwitch` never does an
  unbounded read. The `ai` numbers are low because a row can be about 64 KiB (20 000 three-byte
  characters plus a URL) and one Convex transaction reads at most 16 MiB: code that stores raw items
  must keep a whole row near that size.
- **`ai` on:** backlog = `rawItems` `waiting_ai` received no later than the switch change. `process` →
  schedule `extract` per item (`start` from PR B1 of [ai-form-fill.md](ai-form-fill.md) on); item n of the backlog runs at the
  time of the change + n × 2 s. `onlyNew` → `transitionRawItem(→ manual)` (from the same PR on, an item
  with a live claim is skipped). Count × `AI_COST_PER_ITEM_USD` is shown by 3.2.
- **`discord*` on:** backlog = `paused` rows in scope. A row is released (`pending` + scheduled) only
  when **all** its switches are on (`discord`, its channel, and for `crosspost` the crosspost switch).
  `skip` → `skipped` (`backlog_skipped`) only for rows that already existed when the mode was chosen;
  newer rows are released as with `send`. **`skip` never drops `unpin`, `archive` or `delete`**: those
  rows are released as with `send`, because a dropped takedown could not be enqueued again.
- **`discord*` off:** `pending` rows in scope → `paused`, not yet started deliveries cancelled.
- Other keys have no backlog.

Known limitations:

- `ai` off does not cancel jobs already scheduled, so off → on(`process`) schedules the same
  items twice. A run must check `ai`, then call `claimRawItem`, before the model is called (3.4:
  [ai-form-fill.md](ai-form-fill.md) §4.1, planned).
- With 200+ waiting items, an ingest racing the switch change can leave an item in `waiting_ai` with
  no job; the next off → on picks it up.
- A release chain of one key may release rows that a later `skip` of another key meant to drop.
  An on(`skip`) made before the pause chain has run leaves the still `pending` rows to be sent.
- A new event folded into an old paused row shares that row's fate.
- 3.2 must show an `ai` count of 200 (and a `discord*` count of 1000) as "200+" ("1000+"): the cost
  estimate built from it is then only a lower bound.

---

## 7. `/ingest` HTTP contract

- **Route:** `POST /ingest` on the Convex HTTP actions host; registered in `convex/http.ts`; handler
  `ingestHandler` in `convex/ingest/httpHandler.ts`.
- **Run reports:** `POST /ingest/run` (handler `ingestRunHandler`, same file) lets an external scraper
  ask whether its source is enabled and report a finished run. It uses the same token, the same size limit
  and the same check order as `/ingest`. Request: `IngestRunRequest` in `convex/ingest/contract.ts`, a union
  on `phase`, both variants strict: `start` (`source`) or `finish` (`source`, `foundCount` 0–10 000, optional
  `error` of 1–500 characters).
  - Answers, in check order: 401 `unauthorized` → 413 `too_large` → 400 `invalid_payload` → 403
    `source_mismatch` (body `source` ≠ the token's `sourceKey`) → 403 `not_a_scraper` (the source's kind is
    not `scraper`) → 200.
  - `start` changes nothing and answers `{ enabled: boolean }`: true only when `scraping`,
    `scraping.source:<key>` and `ingest.source:<key>` are all on.
  - `finish` answers `{ ok: true }` and writes to the source: `lastRunAt = now`; `lastItemCount = foundCount`;
    `lastNonEmptyAt = now` if `foundCount > 0`; `lastError = error` (anything shaped like a sender
    token replaced by `[redacted]`), cleared when `error` is absent; and, only
    if `foundCount > 0` **and** there is no `error`, `lastOkAt = now` and `healthAlertedAt` cleared.
  - `foundCount` is the number of entries the sender saw on the source's lists, not the number of new items.
    A quiet week still finds entries, so zero means the page or the parser broke. A sender with several
    sections must report an `error` when any one of them is empty, because the sum alone would hide it.
- **Auth (D16, per-source token):** `Authorization: Bearer <token>` (the word `Bearer` is
  case-sensitive), token
  `kki.<sourceKey>.<secret>` (§10.8 `ingestToken.ts`). The handler, before reading the body:
  1. `parseIngestToken(token)` (regex `^kki\.([a-z0-9-]+)\.([A-Za-z0-9_-]{43})$`); no header or no
     match → 401.
  2. `ctx.runQuery(internal.sources.queries.getIngestTokenHash, { sourceKey })` → `null` (unknown
     source, a kind other than `whatsapp`/`scraper`, or no token issued/revoked) → 401.
  3. `hashIngestToken(token)` (SHA-256 hex over the full token string, `crypto.subtle.digest`) and
     `timingSafeEqualHex(computed, stored)` (XOR over every character, no early exit) → mismatch → 401.
     The authenticated source is the token's `sourceKey`.
- **Token lifecycle (admin with Convex CLI access):**
  `npx convex run sources/cli:rotateIngestToken '{"sourceKey":"startupywpolsce-wa"}'` creates the
  first token or replaces the current one and prints `{ token }` once; Kompas keeps only the hash and
  `ingestTokenRotatedAt`. Only sources of kind `whatsapp` or `scraper` (external HTTP senders) get a
  token; `manual` and `form` → `invalid` (D16). The admin puts the token into the sender's env (wa-worker `INGEST_TOKEN`).
  An unknown `sourceKey` → `not_found`; a key that cannot appear in a token (outside `[a-z0-9-]+`) →
  `invalid`. The old token fails from that moment (one hash per source), so the sender keeps items rejected
  with 401 and re-sends them after its env is updated (4.1). `sources/cli:revokeIngestToken` removes
  the hash; every call for that source then gets 401. On a `manual` or `form` source it changes nothing.
- **Size:** after auth, the handler reads the body as a stream, counts the bytes, and rejects > 65 536
  with 413 (cancelling the stream), regardless of `Content-Length` (which may be absent or false). The
  body is consumed by this count, so the handler keeps the chunks and parses them.
- **Body:** JSON validated by `IngestRequest` (`convex/ingest/contract.ts`):

```ts
IngestRequest = z
  .object({
    source: z.string().regex(/^[a-z0-9-]+$/),
    items: z
      .array(
        z
          .object({
            externalId: z.string().min(1).max(200),
            text: z.string().min(1).max(20_000),
            postedAt: z.number().int().positive().optional(),
            url: z.url({ protocol: /^https$/ }).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();
```

`externalId`, `text` and `url` (and `error` in `IngestRunRequest`) also reject a lone surrogate, which Convex cannot store. `ingestRaw` validates every item with the same item schema before any write and throws `invalid` otherwise, so in-Convex callers get the same rule; it does not limit the number of items. A body that is not valid UTF-8 or JSON gets 400 with `issues: []`.

- **Responses:**

| Case                                                                           | Status | Body                                                                                        |
| ------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------------------------------------- |
| Accepted                                                                       | 200    | `{ results: [{ externalId, status: "created" \| "duplicate" \| "filtered", rawItemId? }] }` |
| Switch off                                                                     | 202    | `{ status: "ignored", reason: "switch_off" }`                                               |
| Missing/malformed token, unknown source, source without a token, hash mismatch | 401    | `{ error: "unauthorized" }`                                                                 |
| Invalid JSON/schema                                                            | 400    | `{ error: "invalid_payload", issues }`                                                      |
| Body `source` ≠ the token's `sourceKey`                                        | 403    | `{ error: "source_mismatch" }`                                                              |
| Too large                                                                      | 413    | `{ error: "too_large" }`                                                                    |
| Server error, any step, both routes                                            | 500    | `{ error: "internal_error" }` (fixed body); the sender retries with the same `externalId`   |

Checks run in this order: auth (401) → size (413) → JSON/schema (400) → source match (403) →
switch (202) → items. `/ingest/run` shares the first four checks, then refuses a source
that is not a `scraper` (403). It answers 200 even with a switch off.

- **URLs:** `z.url` with `https` still accepts forms such as `https://user:pass@host`. For links a
  model proposes, 3.4 settles this in [ai-form-fill.md](ai-form-fill.md) §5.3 (planned).
- **Dedup:** `(sourceKey, externalId)` via `by_source_externalId`.
- **Core:** `ingestRaw(ctx: MutationCtx, { sourceKey, items, submittedBy? }) → IngestResult[]` in
  `convex/ingest/core.ts` (scraper slice; 3.4 extends it): switch check → dedup → insert `waiting_ai` (text as received, D25)
  (or `discarded`/`prefilter`) → schedule `extract` if `ai` is on (from PR B1 of [ai-form-fill.md](ai-form-fill.md) on:
  `start`, 2 s apart within a batch).
  Adapters: `ingestHandler` and in-Convex scrapers (actions) call
  **`internal.ingest.mutations.ingestBatch({ sourceKey, items })`** (scraper slice; 3.4 extends it). An
  external scraper source does not call it directly: it sends items to `/ingest` and reports its runs to
  `/ingest/run`. The form
  calls `api.ingest.mutations.submit` (userMutation, 3.4, rate limit 10/24 h via `by_submittedBy`,
  `submitForm` switch).
- **What the sender (wa-worker, 4.1) must remove before sending:** sender display name and phone
  number, `@mentions`, quoted-reply author names, contact cards. Env: `KOMPAS_INGEST_URL`,
  `INGEST_TOKEN` (the `startupywpolsce-wa` token from `rotateIngestToken`);
  `source: "startupywpolsce-wa"`. There is no server-side scrub (D25), so this is the only removal
  of personal data for this source.

---

## 8. Discord dispatch

### 8.1 Mechanism

Bot via REST only (`DISCORD_BOT_TOKEN`). Lifecycle helpers (§10.1) call `enqueueDiscord`, which
inserts the outbox row and `runAfter(0, internal.discord.actions.deliver, { outboxId })` in the same
transaction. Delivery renders from the current entry (via `toPublicEntry` data + Discord-only
fields), never from a stored payload.

### 8.2 Entry event → outbox action

| Helper (§10.1)                                                          | Action(s)                                                                                                                                                                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publishEntry` (pending → published, or archived → published = restore) | `create` (becomes `update` when a main post exists); on restore also `skipOutboxRows(archive, cancelled_by_restore)` and `unpin` if an archive row was skipped or the post is pinned (R4.9) |
| `patchEntry` on a published entry, rendered fields changed              | `update`                                                                                                                                                                                    |
| `setFeatured(until in future)`                                          | `pin`                                                                                                                                                                                       |
| `setFeatured(null)`, `expireFeatured` cron                              | `unpin`                                                                                                                                                                                     |
| `archiveEntry(reason)`                                                  | `archive` (delivery also unpins)                                                                                                                                                            |
| `withdrawEntry(reason)`                                                 | `delete`                                                                                                                                                                                    |
| `mergeEntry(dup, target)`                                               | dup by status: `pending` → `rejectEntry`; `published`/`archived` → `withdrawEntry(duplicate)` (its `delete` cancels an unsent `create`); target: `update` only if `published`               |
| `deliver` after a successful `create`                                   | `crosspost` (if allowed) and `pin` (if featured at that moment) (R4.10)                                                                                                                     |
| reminders (4.6)                                                         | `remind`                                                                                                                                                                                    |

### 8.3 Route resolution (`resolveRoute(ctx, entry)`, used only for `create`)

1. `discordChannelOverride` → that channel; crosspost allowed iff some route on that channel has
   `crosspost: true`.
2. `szkolenie` with `cost: paid` and not `sponsored` → resolved as `event`.
3. Route `(type, first matching tag)`, else `(type, no tag)`.
4. None → `no_route`.

A channel id that is not digits only is ignored with a warning (an override → `no_route`; a route → the
next one), because no switch could be named after it.

### 8.4 `enqueueDiscord(ctx, { entryId, action, suppressNotifications? })`

**Main post** = the `discordPosts` row with `kind: main` and no `deletedAt`. A later successful
`create` for an entry whose main row has `deletedAt` replaces that row (defensive: after D32
no current path re-creates a deleted post, since `withdrawn` is terminal).

`skipOutboxRows(ctx, { entryId, actions, reason }) → number`: marks `pending`/`paused` rows of the
entry with those actions `skipped` with `reason`, cancels their scheduled functions that have not
started, and returns the count. Lifecycle helpers use it instead of touching `discordOutbox` directly.

Returns `{ kind: "queued" | "paused" | "coalesced", outboxId }` or
`{ kind: "skipped", reason: "no_route" | "no_post" | "no_crosspost" | "sponsoring_off" | "not_published" | "cancelled_create" }`.

| Group    | Actions                                | Entry must be | Channel                 | Sponsoring/visibility gate | No main post yet                                                                                                                                             |
| -------- | -------------------------------------- | ------------- | ----------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| post     | `create`                               | `published`   | `resolveRoute`          | yes                        | — (if a main post exists, treated as `update`)                                                                                                               |
| refresh  | `update`, `pin`, `crosspost`, `remind` | `published`   | main post's `channelId` | yes                        | `update`: fold into a `pending`/`paused` `create` (`coalesced`), else `no_post`; `pin`: `no_post` (the `create`'s delivery pins it, R4.10); others `no_post` |
| unpin    | `unpin`                                | any           | main post's `channelId` | **no**                     | `pending`/`paused` `pin` rows → `skipped` (`cancelled_by_teardown`); result `no_post`. Never touches a `create`.                                             |
| teardown | `archive`, `delete`                    | any           | main post's `channelId` | **no**                     | if a `create` is `pending`/`paused` → it becomes `skipped` (`cancelled_by_teardown`), result `cancelled_create`; else `no_post`                              |

Then, for every group: crosspost gating (R4.3 and site-only entries, `crosspost` only) → coalescing on `pending|paused`
same `(entryId, action)` → switches (`discord`, `discord.channel:<channelId>`, and for crosspost
`discord.crosspost:<channelId>`) → insert `paused` or insert `pending` + schedule.
Coalescing into a `paused` row whose switches are all on releases it: the result is `coalesced` and
`deliver` is scheduled.
`delete` additionally marks every `pending`/`paused` row of the entry `skipped`
(`superseded_by_delete`). `deliver` (3.3) re-runs the same group checks at send time with
`recheckOutboxRow(ctx, row)`, which only reads and returns `{ kind: "send", entry, post }`,
`{ kind: "paused" }` (a switch is off) or `{ kind: "refused" }` (any other refusal: the row becomes
`skipped` (`recheck_refused`), never `failed`). A `create` that returns a `post` is sent as an update
of it, and its switches are those of the post's channel.

**Desired-state rule (R4.11).** Convex does not order concurrent scheduled actions, so no action
relies on the previous one having run:

- `create`/`update`/`archive` render the entry's **current** state (archived → "[NIEAKTUALNE]" /
  "[ODWOŁANE]", published → normal); `archive` and `update` are therefore interchangeable renders.
- `pin`/`unpin` apply the current `featuredUntil` (pin iff featured now), whatever the row says.
- `delete` is final: after it, `deliver` of any other row for the entry finds no main post and
  returns `no_post`.
- After a successful send, `deliver` recomputes the render hash from the current entry; if it differs
  from what was sent (an edit landed while the row was in flight and was coalesced into it), it
  enqueues `update`. `discordPosts.contentHash` stores the sent hash. The render is therefore a pure
  function of entry + sources + switch state, with absolute dates only (`<t:…:D>`/`<t:…:F>`; never
  computed "za 3 dni" text), otherwise the check loops.
- Changes to `sources.attribution`, `sources.promoLine` or `promo.source:*` do not refresh posts
  already on Discord automatically. 3.3 provides an admin action "odśwież posty źródła" that enqueues
  `update` for every entry with a main post and that key in `attributionSourceKeys` (batched like
  §6.3).

Known limitations for 3.3: `deliver` must claim a row before sending (otherwise it can send twice);
releasing a backlog has no rate limit; a teardown during a `create` already being sent can leave a
withdrawn entry on Discord; a repeated `create` after `needs_review`/`failed` can post twice; a
`create` that later events fold into keeps its first channel and ping flag. `discordPosts.channelId`
must be written only from a successfully sent outbox row.

### 8.5 Outbox state machine (delivery and retries implemented by 3.3)

```
pending ──deliver ok─────────────────────────────▶ sent
pending ──4xx except 429─────────────────────────▶ failed
pending ──429 / 5xx / network────────────────────▶ pending (attempts+1, nextAttemptAt = retry_after or 1 min·2^n)
pending ──attempts ≥ 5───────────────────────────▶ failed
pending ──create uncertain after 10 min──────────▶ needs_review
pending ──switch off─────────────────────────────▶ paused
pending ──re-check refused (§8.4, not a switch)───▶ skipped (recheck_refused)
pending|paused ──archive / delete / unpin / restore / superseded (§8.4, R4.9)──▶ skipped
paused  ──backlog "send"─────────────────────────▶ pending
paused  ──backlog "skip"─────────────────────────▶ skipped
failed|needs_review ──"ponów" (moderator, 3.3)───▶ pending
```

`create` sends `nonce` + `enforce_nonce: true`. Crosspost, pin and remind failures never roll back
the publication. Sweeper `internal.discord.crons.retry` (every 5 min) re-schedules due `pending` rows
with no live scheduled function.

### 8.6 Threads

No automatic threads (D9).

---

## 9. Accounts and login

- `convex/auth.ts`: `convexAuth({ providers: [passwordProvider], signIn: { maxFailedAttempsPerHour: 10 },
callbacks: { afterUserCreatedOrUpdated } })` (the spelling is the library's), exporting
  `auth, signIn, signOut, store, isAuthenticated`. `convex/auth.config.ts`; `convex/http.ts` calls
  `auth.addHttpRoutes(http)`.
- `convex/accounts/auth.ts`: `passwordProvider` wraps the library's `Password` provider
  (id `password`, `verify` and `reset` through `EmailCode`) and filters what reaches it:
  - Each flow gets **only its own fields**; anything else is dropped, so the library never acts on a
    field that was not checked here.
  - The e-mail is trimmed, lower-cased and validated, in every flow and in `grantRole`.
  - `reset-verification` requires `code` and `newPassword`.
  - `email-verification` **with a `code` also requires the account's password**. Without it the owner
    of an address could confirm an account that a stranger registered with it, and the stranger's
    password would start to work. The owner's way in is the reset flow.
  - Password length (≥ 10 characters) is checked first, and the `signUp` flow runs the password check
    under the failed-attempt limit.
  - A malformed call → `invalid`.
- `EmailCode`: 8-digit codes from `crypto.getRandomValues`, valid 15 min, single use, sent with
  `sendEmail`. The failed-attempt limit is a token bucket: 10 at once, then one per 6 min.
- **Limit on code e-mails** (`internal.accounts.mutations.reserveCodeEmail`, component
  `@convex-dev/rate-limiter` installed in `convex/convex.config.ts`): one token bucket per normalised
  address, 3 at once, then one per hour. It is shared by every flow that ends in an e-mail: `reset`,
  `email-verification` without a `code` for an unconfirmed account, and `signUp` or `signIn` of a new
  or unconfirmed account, after the password check.
  - It is checked **before** the library makes the new code, so a refused request (`rate_limited`)
    sends nothing and the last code keeps working.
  - An address without an account and a sign-up refused by `registration` count nothing. A confirmed
    account signs in without using it, and a resend for it is refused without counting. A send that
    fails still counts.
  - Accepted: a stranger can use up the limit of someone else's address. The codes go to the owner's
    inbox and only the newest one is valid, for 15 min, but while the stranger keeps asking the owner
    may be unable to request one at a chosen time.
  - The limiter keeps the plain address in a component table, so deleting an account must also call
    `rateLimiter.reset` for it.
- `afterUserCreatedOrUpdated`: for a new user it checks `registration` and creates the profile
  (`role: user`). It runs in the transaction that inserts the user, so a refused sign-up leaves no row.
- Role changes: `changeRole(ctx, { userId, to, by? })` in `convex/lib/roles.ts` writes `profiles` +
  `roleLog`. It throws `conflict` when the last admin would be demoted, and when an account whose
  e-mail is not confirmed would be raised to `moderator` or `admin` (lowering is always allowed).
  Used by `api.accounts.mutations.setRole` (adminMutation, 3.2 builds the UI) and
  `internal.accounts.cli.grantRole({ email, role })` (unknown e-mail → `not_found`).
- `convex/lib/email.ts`: `sendEmail({ to, subject, text })`, `EMAIL_PROVIDER` `log` (default) |
  `resend`. `log` masks the address but prints the text, **code included**, to the Convex logs, so it
  works only when `SITE_URL` is a localhost address (`localhost`, `127.0.0.1`, `[::1]`). Otherwise,
  also when `SITE_URL` is unset, sending fails with a `config` error.
  Resend calls time out after 10 s. Errors carry `code` `config` or `unavailable` and never quote the
  key.
- First admin: `docs/runbook-bootstrap.md`.
- Frontend: when online, `ConvexAuthProvider` with `shouldHandleCode={false}` (a `?code=` link must
  not sign the visitor out) and an in-memory token storage when the browser blocks `localStorage`.
  Screens come in 3.2 (`src/features/account/`).
- Banner and source link (R6): the banner appears when `ping` has not answered within 10 s; "Kod
  źródłowy" points to the repository, or to `/tree/<VITE_COMMIT_SHA>` when that looks like a commit.

**Before registration opens to the public** (none of this is built yet): an app-wide cap on code
e-mails (the limit above is per address only, so many addresses still mean many e-mails; plus-sign
addresses such as `jan+1@` have separate limits but one inbox, and the cap must cover them),
protection against locking an owner out with wrong codes, no account enumeration through error
messages (`rate_limited` included: it answers only for an address that would get a code), error
names the UI can rely on, and a stop to anonymous writes to `authRateLimits`: `auth:signIn` without
a `provider`, with any `email` and a `code`, skips `passwordProvider` and stores a row even while
registration is off, so the table grows without bound and a real address's code attempts can be used
up. On production set `EMAIL_PROVIDER=resend` before auth is first deployed, and never set
`AUTH_LOG_LEVEL=DEBUG` or `AUTH_LOG_SECRETS=true`.

---

## 10. Shared helpers (`convex/lib/`)

### 10.1 Entry lifecycle (`entries.ts`): the only code that writes `entries.status`

| Helper                                         | Allowed from → to                                                                                           | Effects                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `insertEntry(ctx, NewEntry)`                   | – → `pending` (or `published` via `publishEntry` right after)                                               | defaults: `sponsored:false`, `discordPing:false`, `tags:[]`; `slug` via `uniqueSlug`; `attributionSourceKeys`, `noCrosspost` from the source; `searchText`; `sortAt`; `updatedAt`. Unknown `sourceKey` → `invalid`; `sponsored:true` while `sponsoring` off → `switch_off`.                                                                                      |
| `patchEntry(ctx, id, patch, { by })`           | any non-terminal status, status unchanged                                                                   | rejects `slug` change after publication, `noCrosspost:false` while a contributing source has it, `sponsored:true` while off, shrinking `attributionSourceKeys`, any `status`/`archiveReason`/`withdrawReason`/`mergedInto`/`sortAt`/`searchText` key; refreshes `searchText`, `sortAt`, `updatedAt`; enqueues `update` if published and rendered fields changed. |
| `publishEntry(ctx, id, { by, discordPing? })`  | `pending` → `published`; `archived` → `published`                                                           | sets `publishedAt` (first time), clears `archiveReason`, recomputes `sortAt`; always enqueues `create` (→ `update` if posted); on restore calls `skipOutboxRows({ actions: ["archive"], reason: "cancelled_by_restore" })` and enqueues `unpin` if that skipped ≥ 1 row or the main post is `pinned` (R4.9).                                                     |
| `rejectEntry(ctx, id, { by })`                 | `pending` → `rejected`                                                                                      | –                                                                                                                                                                                                                                                                                                                                                                |
| `setFeatured(ctx, id, until \| null, { by? })` | `published` only                                                                                            | `pin` / `unpin`.                                                                                                                                                                                                                                                                                                                                                 |
| `archiveEntry(ctx, id, reason, { by? })`       | `published` → `archived`                                                                                    | sets `archiveReason`, clears `featuredUntil`; `archive`.                                                                                                                                                                                                                                                                                                         |
| `withdrawEntry(ctx, id, reason, { by? })`      | `published` \| `archived` → `withdrawn`                                                                     | sets `withdrawReason`, clears `featuredUntil`; `delete`.                                                                                                                                                                                                                                                                                                         |
| `mergeEntry(ctx, dupId, targetId, { by })`     | dup `pending` → `rejected`; dup `published`/`archived` → `withdrawn` (`duplicate`); target status unchanged | preconditions, else `conflict`: `dupId ≠ targetId`; neither terminal; neither has `mergedInto`. Sets `dup.mergedInto`; target `attributionSourceKeys` ∪= dup's (+ dup `sourceKey` if that source has `attribution`, `newsSiteOnly` or `noCrosspost`), `noCrosspost` \|\|= dup's; target `update` only if target is `published`.                                  |
| `uniqueSlug(ctx, title)`                       | –                                                                                                           | diacritics folded, `[a-z0-9-]`, ≤ 60 chars, `-2`, `-3`…                                                                                                                                                                                                                                                                                                          |

Terminal statuses: `rejected`, `withdrawn`. Archived entries can be restored or withdrawn.

Every change writes a `moderationLog` row (§4.9) in the same transaction through `logModeration`;
`by` is the helper's argument. `setFeatured`, `archiveEntry` and `withdrawEntry` also accept an
optional last argument `{ by? }`; without it (cron, CLI) the row has no `by`.

- `insertEntry` → `create`, `by` = `createdBy`, with `rawItemId` when set.
- `publishEntry` → `publish`, or `restore` from `archived`. `rejectEntry` → `reject`.
- `patchEntry` → `edit`, only if a stored field value changed (derived fields do not count).
- `setFeatured` → `feature` or `unfeature`, only if `featuredUntil` changed.
- `archiveEntry` → `archive`, `withdrawEntry` → `withdraw`, both with `reason`.
- `mergeEntry` → `merge` on both entries, besides the duplicate's `reject` or `withdraw`.

`insertEntry` takes only the `NewEntry` fields; anything else on the object is ignored. In
`patchEntry`, `undefined` on a required field means "not provided" and on an optional one clears it.
`setFeatured` with a time that is not in the future → `invalid`. `uniqueSlug` falls back to `wpis`
for an empty result, tries suffixes up to `-21`, then one random suffix, then throws `conflict` (treat
it as retryable).

Known limitations:

- `noCrosspost` set on a source later does not cover its existing entries; `newsSiteOnly` is read live.
- Merges can chain (A→B, then B→C); readers of `mergedInto` must follow the chain.
- Sending an unchanged `sponsored: true` while `sponsoring` is off rejects the whole patch: forms must
  send changed fields only.
- A published entry whose `create` was skipped is not posted by a later edit (`update` → `no_post`);
  archive and restore it.

### 10.2 Public read contract

- `convex/lib/publicEntry.ts`: `type PublicEntry`, `toPublicEntry(ctx, entry): Promise<PublicEntry>`.

```ts
type PublicEntry = {
  slug: string;
  type: EntryType;
  title: string;
  summary: string;
  body?: string;
  organizer?: string;
  location?: string;
  isOnline?: boolean;
  url?: string;
  tags: string[];
  stages?: Stage[];
  amountText?: string;
  amountMaxPln?: number;
  cost?: Cost;
  startsAt?: number;
  endsAt?: number;
  deadline?: number;
  publishedAt: number;
  archived: boolean;
  archiveReason?: ArchiveReason;
  featured: boolean; // featuredUntil > now
  sponsored: boolean; // label "Sponsorowane" everywhere when true
  attributions: { name: string; url?: string }[]; // live from sources (D26), always present
  promos: { sourceName: string; line: string }[]; // only sources with promo.source:<key> on
  program?: { slug: string; name: string };
  siteOnly: boolean; // isSiteOnly (D22): Kompas site + Discord only
};
```

`toPublicEntry` throws `invalid` for an entry that was never published. Attributions and promos come
only from `attributionSourceKeys`, and only for sources that have an `attribution`: a source with a
`promoLine` but no `attribution` shows no promo, and the internal `sources.name` is never public.
Never includes `createdBy`, `rawItemId`, `discord*`, `mergedInto`, `searchText`, `sourceRef`.

- Public queries in `convex/entries/queries.ts` (stubs in 2.1 returning empty results with the final
  validators and return types; 3.1 implements):
  - Every public read query takes `includeSiteOnly?: boolean` (default `false`). Without `true`,
    entries for which `isSiteOnly` holds are dropped (R7.3, D22), as a post-filter. Only the Kompas
    SPA passes `true`; `api/*` (MCP, feeds, OG) and the landing widget never do (R7.4).
  - `api.entries.queries.list({ type?, stage?, tag?, from?, to?, featured?, order?, includeSiteOnly?, excludeNews?, sort?, paginationOpts })` →
    `PaginationResult<PublicEntry>`; listed entries, `order` `"asc"` (default) or `"desc"`.
    - `sort: "date"` (default) pages on `by_status_sortAt` (D33), `"published"` on
      `by_status_publishedAt`. `from`/`to` = inclusive range on the chosen key.
    - `excludeNews: true` (default `false`) leaves news out: with `"date"` as the index range
      `sortAt < UNDATED_SORT_BASE`, with `"published"` as a filter.
    - `type` = filter on the query. A `type` other than `news` uses the same index range as
      `excludeNews`.
    - `featured: true` pages on `by_status_featuredUntil` with `featuredUntil > 0`, ordered by that
      field; `featuredUntil > now` is a post-filter (a cursor is valid only for exactly the same
      query), `sort` is ignored and `from`/`to` are post-filters.
    - `tag`, `stage`, ended entries (`hasEnded`, §10.9), site-only and sponsoring are post-filters.
    - The server always sets `maximumRowsRead: 200` itself and ignores the client's value, so a
      page may be short or empty while `isDone` is `false`; clients keep loading.
  - `api.entries.queries.getBySlug({ slug, includeSiteOnly? })` → `PublicEntry | null` (listed or
    archived; `null` for a site-only entry without `includeSiteOnly: true`).
  - `api.entries.queries.upcoming({ type?, limit, includeSiteOnly? })` (limit ≤ 20) →
    `PublicEntry[]`, listed entries with `startsAt ≥ now` ascending (landing widget, MCP
    `upcoming_events`); after the ended and site-only post-filters it keeps reading until `limit` results, the
    end of the range or 1024 scanned rows.
  - `api.entries.queries.search({ query, type?, limit, includeSiteOnly? })` (limit ≤ 20) →
    `PublicEntry[]` via `search_text` (MCP `search_opportunities`), without ended entries, filled up to `limit` the same way,
    bounded by Convex's 1024-hit scan limit for a search query (not by the end of the data).
  - Time in queries: `featured`, `upcoming`, the `featured` filter and `hasEnded` use `Date.now()` at
    query time. Convex does not re-run subscriptions as time passes, so a live client can show a stale
    `featured` until `expireFeatured` writes (≤ 15 min), or an ended entry until the page reloads or its data changes. This is expected, not a bug.

### 10.3 Visibility (`visibility.ts`)

`isListed(ctx, entry)`: `published`, no `mergedInto`, and (`!sponsored` or `sponsoring` on).
`isViewable(ctx, entry)`: `isListed`, or `archived` with the same merge/sponsoring rules.
`isSiteOnly(ctx, entry)`: `entry.type === "news"` and some source in `[entry.sourceKey,
...entry.attributionSourceKeys]` has `newsSiteOnly: true` (read live, D22). Independent of
`isListed`/`isViewable`: a site-only entry is listed on the site and on Discord; the public queries
apply it on top (R7.3).

### 10.4 Discord (`discordOutbox.ts`)

`enqueueDiscord`, `skipOutboxRows`, `resolveRoute`, `recheckOutboxRow`, `readMainPost`, `pauseInScope`,
`releasePaused`. Only lifecycle
helpers, crons and `deliver` call `enqueueDiscord`/`skipOutboxRows`.

### 10.5 Raw items (`rawItems.ts`)

`transitionRawItem(ctx, id, to, extra)` enforces:

| From         | To           | By                                                                                                                                                                                                                                                                                                             | Extra                                                                                                             |
| ------------ | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| (insert)     | `waiting_ai` | `ingestRaw`                                                                                                                                                                                                                                                                                                    | –                                                                                                                 |
| (insert)     | `discarded`  | `ingestRaw` pre-filter                                                                                                                                                                                                                                                                                         | `discardReason: prefilter`                                                                                        |
| `waiting_ai` | `discarded`  | no caller: every model reply ends in the queue ([ai-form-fill.md](ai-form-fill.md) §1, A4); kept for automatic discarding (§14 there), only for `relevant:false` with `confidence ≥ 0.7`                                                                                                                       | `irrelevant`, `extraction` `{ ok: true }`                                                                         |
| `waiting_ai` | `manual`     | a model run that ends (planned, [ai-form-fill.md](ai-form-fill.md) §4.1), with any reply, complete or not, "irrelevant" included, or with an error; `ai` backlog `onlyNew` (no `extraction`); `eraseRawItem`, on the way to `discarded` (no `extraction`); a moderator picks the item up or dismisses it (3.2) | optional `extraction` (`{ ok: true }` or `{ ok: false, errorCode }`); optional `suggestion`, only with `ok: true` |
| `manual`     | `waiting_ai` | a moderator asks the model again: `fillRawItem` (planned, [ai-form-fill.md](ai-form-fill.md) §4.2)                                                                                                                                                                                                             | none; clears `extraction`, `suggestion` and `extractionStartedAt`                                                 |
| `manual`     | `processed`  | moderator creates the entry by hand (3.2)                                                                                                                                                                                                                                                                      | `entryId`                                                                                                         |
| `manual`     | `discarded`  | moderator dismisses (3.2); `eraseRawItem`                                                                                                                                                                                                                                                                      | `dismissed`                                                                                                       |
| `discarded`  | `manual`     | moderator restores (3.2)                                                                                                                                                                                                                                                                                       | –                                                                                                                 |

`IRRELEVANT_DISCARD_MIN_CONFIDENCE = 0.7` is exported. `id: null` is an insert, with the item in
`extra.item`. A wrong move → `conflict`, a wrong `extra` → `invalid`; check `state` first, because a
late result can get either. `processed` checks that the entry exists, not that it is `pending`.

`claimRawItem(ctx, id) → boolean` sets `extractionStartedAt` on a `waiting_ai` item and returns
`true`. It returns `false` for a missing item, another state, or a live claim:
`hasLiveClaim(item, now)`, a claim younger than `CLAIM_TTL_MS` (10 minutes). It does not check the `ai`
switch. 10 minutes because `ai/config.ts` caps a call at 4 × 120 s plus short waits, about 8 minutes;
raising those caps means raising this one.

### 10.6 AI extraction contract

- `convex/ai/schemas/entryExtraction.ts`: `ENTRY_EXTRACTION_SCHEMA_NAME = "entryExtraction"`, Zod
  `EntryExtraction`, every property **required and nullable**: `relevant: boolean`,
  `confidence: number` (how sure the model is about `relevant`), `type: EntryType | null`, `title`,
  `summary`, `organizer`, `location`, `url`, `amountText`: `string | null`, `isOnline: boolean | null`,
  `tags: string[]`, `stages: Stage[]`, `amountMaxPln: number | null`, `cost: Cost | null`, `startsAt`,
  `endsAt`, `deadline`: `null` or `{ year: number | null, month: number, day: number, time: string | null,
quote: string }` (`time` is "HH:MM", Warsaw wall clock), and `unsure`: names of fields the model itself
  is not sure about.
- All objects are strict: an unknown key makes the reply `bad_response`. No number has a range in the
  schema, because some providers may refuse the JSON Schema limits; ranges are checked in code, and
  which links are kept is decided there too ([ai-form-fill.md](ai-form-fill.md) §5, planned).
- `convex/ai/mock.ts`: markers are recognised **anywhere** in the prompt (prompts put instructions
  before the text): `[mock:error]` (`unavailable`), `[mock:timeout]`, `[mock:bad_response]` (a reply
  that fails the schema → `bad_response`) and `[mock:variant=<name>]`, which picks the fixture
  `<schemaName>:<name>`. Fixtures: `summary`, `entryExtraction` (relevant Łódź grant),
  `entryExtraction:irrelevant` (`relevant:false`, `confidence:0.9`), `entryExtraction:lowconf`
  (`relevant:false`, `confidence:0.4`), `entryExtraction:partial` (relevant, most fields `null`),
  `entryExtraction:doubtful` (a date without a year, `unsure: ["location"]`) and
  `entryExtraction:hostile` (HTML in the title, a link and an `amountText` that are not in the text).

### 10.7 Personal data: known limitation (D25)

There is no server-side scrub and no `pii.ts`. The WhatsApp worker strips sender names and numbers
before sending (§7). Text from the "Zgłoś wpis" form and from scrapers, including any names, e-mail
addresses and phone numbers it contains, is stored in `rawItems.text` and sent to the AI provider
unchanged. Plan §6.5 ("dane osobowe usuwane przed modelem") therefore does not hold for the form or for
scraper sources. An external scraper source may remove e-mail addresses and phone numbers before sending;
Kompas does not rely on that and still scrubs nothing. The privacy policy (0.7) and a DPA with the AI
provider (chosen in 0.10) must cover it.

### 10.8 Ingest tokens (`ingestToken.ts`, D16)

`generateIngestToken(sourceKey): string` (`kki.<sourceKey>.<secret>`, 32 bytes from
`crypto.getRandomValues`, base64url without padding; called only from an action),
`parseIngestToken(token): { sourceKey: string } | null`, `hashIngestToken(token): Promise<string>`
(SHA-256 hex via `crypto.subtle.digest`), `timingSafeEqualHex(a, b): boolean` (false on length
mismatch; otherwise XOR over every character, no early exit).

### 10.9 Others

`enums.ts`, `errors.ts`, `functions.ts`, `switches.ts`, `roles.ts`, `email.ts` as above.

`entryDates.ts` (pure, no server imports) says when an entry ends and how it sorts: `isEventType`,
`activeUntil`, `hasEnded`, `entryTiming`, `sortAtOf`; the rules are in
[list-and-moderation.md](list-and-moderation.md) §3.1 and §3.2.

---

## 11. Features, hot files, ownership

### 11.1 Features

| Feature                   | Tables (2.1)                                     | Created in 2.1 (stub = final name/args, empty body)                                                                                                         | Implemented by                                                                                                                                                  |
| ------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts`                | `profiles`, `roleLog`                            | `auth.ts` (provider, callback), `cli.ts` `grantRole`, `mutations.ts` `setRole` (real)                                                                       | 2.1; `queries.ts` `me` (real) and UI 3.2                                                                                                                        |
| `health`                  | –                                                | `queries.ts` `ping` (real)                                                                                                                                  | 2.1                                                                                                                                                             |
| `entries`                 | `entries`                                        | `queries.ts` `list`/`getBySlug`/`upcoming`/`search` (stubs), `crons.ts` `expireFeatured`/`archivePastDeadline` (stubs)                                      | 3.1                                                                                                                                                             |
| `moderation`              | `moderationLog`                                  | –                                                                                                                                                           | 3.2 (uses §10.1 only)                                                                                                                                           |
| `switches`                | `switches`, `switchLog`                          | `queries.ts` `get`/`publicState`, `mutations.ts` `set`, `cli.ts` `set` (real)                                                                               | 2.1; UI 3.2                                                                                                                                                     |
| `discord`                 | `discordRoutes`, `discordPosts`, `discordOutbox` | `actions.ts` `deliver`, `crons.ts` `retry` (stubs)                                                                                                          | 3.3                                                                                                                                                             |
| `ingest`                  | `rawItems`                                       | `httpHandler.ts` (`ingestHandler`, `ingestRunHandler`), `contract.ts` (real)                                                                                | scraper slice (adds `core.ts`, `mutations.ts`, `cli.ts`, real `httpHandler.ts`); 3.4 extends                                                                    |
| `extraction`              | –                                                | `actions.ts` `extract` (stub)                                                                                                                               | 3.4: [ai-form-fill.md](ai-form-fill.md) §4.1                                                                                                                    |
| `sources`                 | `sources`                                        | `seed.ts`, `cli.ts` `rotateIngestToken`/`setIngestTokenHash`/`revokeIngestToken`, `queries.ts` `getIngestTokenHash` (real); `crons.ts` `checkHealth` (real) | 2.1; scraper slice (`createSource`, `getRunState`, `getHealthAlert`, `mutations.ts` `reportRun`, `actions.ts`, `checkHealth`, all real); in-Convex scrapers 4.2 |
| `programs`                | `programs`                                       | –                                                                                                                                                           | 3.6                                                                                                                                                             |
| `submit` (frontend)       | –                                                | –                                                                                                                                                           | 3.4                                                                                                                                                             |
| Vercel `api/`             | –                                                | `_lib/convex.ts` (real), `mcp.ts`, `og.ts`, `feed.ts`, `ical.ts`, `sitemap.ts` (501 stubs)                                                                  | 3.5 (mcp), 3.7 (og, sitemap), 3.1 (feed, ical)                                                                                                                  |
| `seo`, `guide`, `reviews` | –                                                | –                                                                                                                                                           | 3.7, 4.4, 4.5                                                                                                                                                   |

Frontend routes: a feature's `navLabel` is optional; without it the route exists but has no menu link.
Not built yet ([list-and-moderation.md](list-and-moderation.md) §3.6): the default export of
`feature.tsx` may be one feature or an array of them, and a feature may have
`links?: { place: "footer" | "panel"; label: string; minRole?: "moderator" | "admin" }[]`. `navLabel`
stays for the main menu; footer and panel-menu links are built only from registered features.
A page that throws (in offline mode any Convex hook does, as there is no provider) is replaced by
`RouteError` inside the layout, so the banner, menu and source link stay.

### 11.2 Hot files

The list is `.github/hot-files.txt`; it includes `convex/http.ts`, `convex/auth.ts`,
`convex/auth.config.ts`, `convex/crons.ts` and `api/_lib/**`.

### 11.3 Vercel `api/`

- `tsconfig.api.json` (includes `api`, types `node`, `module: ESNext`, `moduleResolution: bundler`),
  referenced from `tsconfig.json`; ESLint covers it.
- ESLint, `api/**`: relative imports need the `.js` extension (Vercel runs ES modules); from `convex/`
  only `_generated/api.js` may be imported as a value, everything else with `import type`. The rule does not see a computed `import()` (template or variable).
- `api/_lib/convex.ts`: `getConvexClient(): ConvexHttpClient` from `CONVEX_URL`, a new client per call
  (throws a clear config error when unset); `siteUrl()` from `SITE_URL`, which has **no trailing
  slash**.
- Handlers use Web-standard `GET`/`POST(request: Request): Response` (D30). Handler tests go in
  `api/_tests/<name>.test.ts`; only `api/_lib/` and `api/_tests/` tests run.
- `vercel.json` rewrites, in order: `/feed.xml` → `/api/feed`; `/events.ics` → `/api/ical`;
  `/sitemap.xml` → `/api/sitemap`; `/w/:slug` with a link-preview `user-agent` condition (`has`
  header regex for exactly: facebookexternalhit, LinkedInBot, Twitterbot, Slackbot, Discordbot,
  WhatsApp, TelegramBot; **no** generic bot/crawler/spider, so Googlebot/Bingbot get the SPA, D35)
  → `/api/og?slug=:slug`; SPA catch-all `/((?!api/).*)` → `/index.html`. Behaviour on a real
  deployment is verified in 2.2.
- MCP: `/api/mcp` with `@modelcontextprotocol/sdk`.

### 11.4 What deployment (2.2) still has to do

No `convex/` files. Convex dev/prod in EU. Convex env: `SITE_URL`, `JWT_PRIVATE_KEY`, `JWKS`,
`EMAIL_PROVIDER=resend` (**before auth is first deployed**), `EMAIL_API_KEY`, `EMAIL_FROM`, `AI_*`;
never `AUTH_LOG_LEVEL=DEBUG` or `AUTH_LOG_SECRETS=true`. Vercel env `CONVEX_URL`, `SITE_URL`. GitHub
deploy secrets, Spend Management, domain. `deploy.yml`: run `sources/seed:run` and a health check
(`ping` against the URL baked into the bundle) after deploy. Ingest tokens for external senders.
On a preview, call every `/api/*` (501 expected) and check the rewrites, also `/w/<slug>/` with a
trailing slash; `vercel build` does not stop on type errors. Apply to Convex for Open Source. Smoke-test a Discord backlog on a real
backend (the `_creationTime` cut-off was tested only with `convex-test`). `DISCORD_BOT_TOKEN` waits
for 3.3.

---

## 12. Notes for later work

- Every step respects its switch, with a test (plan §5).
- Entry writes only via §10.1; raw-item state only via `transitionRawItem`; Discord only via
  `enqueueDiscord`; public output only via `toPublicEntry`.
- 3.1: clamp `limit`/`numItems` (≤ 20 where stated) and filter with `isListed`/`isViewable` before
  `toPublicEntry`. One test per query (`list`, `getBySlug` → `null`, `upcoming` and `search` still
  filling up to `limit`) with and without `includeSiteOnly`; `search` is bounded by the 1024-hit scan
  (§10.2). Opportunity views call `list` without `from`, which would drop events under way; the news
  section uses `list({ type: "news", sort: "published", order: "desc", includeSiteOnly: true })`
  (`sort`: §10.2). `archivePastDeadline`
  archives published entries (`expired`) for which `hasEnded` (§10.9) holds.
- 3.2: the "enter code" screen sends `password` with `code`; when sign-up fails for an existing
  account, offer a reset. The backend banner covers only the first answer, not a later disconnect. With readable but not writable storage a
  signed-in user looks signed out. No screen or function lets an admin end a user's sessions yet.
- Scraper slice: text from every path (the form too) is stored as received (D25). `/ingest` keeps the §7 check order and answers 403
  `source_mismatch` when the body `source` differs from the token's `sourceKey`. `ingestRaw` checks
  duplicates and length, inserts with `transitionRawItem` and sets `receivedAt = Date.now()` in the
  mutation.
- 3.4, first part (the model fills the queue form): [ai-form-fill.md](ai-form-fill.md).
- 3.4, second part: `submit` rate limit 10/24 h (`rate_limited`), `submitForm` switch; extends `ingestRaw`
  with the pre-filter and `submittedBy`.
- External senders (4.1): the wa-worker reads its per-source token from `INGEST_TOKEN`; on 401 keep the items and re-send them after the token is updated.
- 3.5: MCP server info includes the repository URL (AGPL §13); `sponsored` and attribution in every
  result; a readable message when `mcp` is off. Import the MCP SDK only from `api/mcp.ts`.
- 3.1/3.5/3.7/4.3: only the SPA passes `includeSiteOnly: true` (R7.4); MCP, RSS/iCal, OG,
  `sitemap.xml` and the landing widget never do. Feeds, OG and sitemap use only
  `list`/`getBySlug`/`upcoming`. Tests: a StartupywPolsce.pl `news` entry is absent from MCP and feed
  output and present on the site; after a type change to `dofinansowanie` it appears in both.
- 3.7: a StartupywPolsce.pl news slug gets the generic OG card, and `sitemap.xml` leaves such news out.
- 4.3 (landing widget): calls `upcoming`/`list` without `includeSiteOnly`; a test shows that a
  StartupywPolsce.pl `news` entry is absent.
- 3.7: ship before links are shared publicly (preview bots get 501 until then). `/api/og` returns
  readable HTML for the entry (title, summary, dates; the same content as the SPA page) with a canonical
  link to `<SITE_URL>/w/<slug>`, and the generic card
  when `getBySlug` returns `null` (D22).
- 3.3: `deliver` follows the §8.4 desired-state rule (render the current state; pin iff featured now;
  after a send, re-render and enqueue `update` if the hash differs); after a successful `create` it enqueues
  `crosspost` (if allowed) and `pin` (if featured); a refused send-time re-check → `skipped`
  (`recheck_refused`). The render is a pure function of entry + sources + switches with absolute
  dates. Admin action "odśwież posty źródła" (§8.4); there is no index on `attributionSourceKeys`, so
  scan in batches.
- 6.1: turning `sponsoring` off enqueues nothing and leaves posted sponsored messages on Discord
  (D32); only new sponsored entries and posts are blocked, and the site, MCP and feeds hide them.
  Document this exception to "ukryte wszędzie" in the admin switch description. A kept post's link
  opens a neutral "wpis niedostępny" page and edits do not reach it. Switching back on sends nothing
  automatically in wave 2.
- 5.4/6.2 and every later output (digests, `/kompas` commands): call `isSiteOnly` explicitly, also from internal queries; only the
  Kompas site and Discord may include site-only entries (D22).

---

## 13. Testing strategy

- `convex-test` next to code; identity via `t.withIdentity({ subject: "<userId>|<sessionId>" })` plus a
  `profiles` row (helper `convex/lib/testing/fixtures.ts`).
- Scheduler: `vi.useFakeTimers()` + `t.finishAllScheduledFunctions(vi.runAllTimers)`.
- HTTP: `t.fetch` for `/ingest`.
- Vercel handlers: `api/_tests/`.
- E-mail `log` in tests; `resend` with stubbed `fetch`. No test calls Discord, Resend or a model.
- `npm run verify` green after every change.

---

## 14. Contract (shared names)

Shared names that feature work relies on (D31).

### Tables, fields, indexes

§4 in full (with `sources.lastOkAt` and `sources.healthAlertedAt`): `entries`, `rawItems`, `sources`, `programs`, `discordRoutes`, `discordPosts`,
`discordOutbox`, `switches`, `switchLog`, `profiles`, `roleLog`, `moderationLog`, plus `authTables`.

### Enums

`convex/lib/enums.ts`: all of §4.1.

### `convex/lib/` exports

| File                               | Exports                                                                                                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `functions.ts`                     | `publicQuery`, `userQuery`, `userMutation`, `moderatorQuery`, `moderatorMutation`, `adminQuery`, `adminMutation`, `type Viewer`, `isWrapped`                                  |
| `errors.ts`                        | `type AppErrorCode`, `appError`                                                                                                                                               |
| `switches.ts`                      | `type SwitchKey`, `type BacklogMode`, `SWITCH_DEFAULTS`, `SWITCH_PATTERNS`, `isValidSwitchKey`, `isEnabled`, `assertEnabled`, `setSwitch`, `backlogCount`, `backlogScopeOf`   |
| `entries.ts`                       | `type NewEntry`, `type EntryPatch`, `insertEntry`, `patchEntry`, `publishEntry`, `rejectEntry`, `setFeatured`, `archiveEntry`, `withdrawEntry`, `mergeEntry`, `uniqueSlug`    |
| `publicEntry.ts`                   | `type PublicEntry`, `publicEntryValidator`, `toPublicEntry`                                                                                                                   |
| `visibility.ts`                    | `isListed`, `isViewable`, `isSiteOnly`                                                                                                                                        |
| `discordOutbox.ts`                 | `enqueueDiscord`, `skipOutboxRows`, `resolveRoute`, `pauseInScope`, `releasePaused`, `recheckOutboxRow`, `readMainPost`, `type SendCheck`, `type EnqueueResult`, `type Route` |
| `rawItems.ts`                      | `transitionRawItem`, `claimRawItem`, `hasLiveClaim`, `CLAIM_TTL_MS`, `IRRELEVANT_DISCARD_MIN_CONFIDENCE`                                                                      |
| `sources.ts`                       | `getSourceByKey`                                                                                                                                                              |
| `random.ts`                        | `randomAlphanumeric` (not for secrets)                                                                                                                                        |
| `ingestToken.ts`                   | `generateIngestToken`, `parseIngestToken`, `hashIngestToken`, `timingSafeEqualHex`                                                                                            |
| `moderationLog.ts`                 | `logModeration`, `type ModerationLogRow`                                                                                                                                      |
| `entryDates.ts`                    | `isEventType`, `activeUntil`, `hasEnded`, `entryTiming`, `sortAtOf`, `UNDATED_SORT_BASE`, `NEWS_SORT_BASE`, types `EntryDates`, `EntryTiming`                                 |
| `roles.ts`                         | `changeRole`                                                                                                                                                                  |
| `email.ts`                         | `sendEmail`                                                                                                                                                                   |
| `accounts/auth.ts` (not in `lib/`) | `passwordProvider`, `afterUserCreatedOrUpdated`, `emailSchema`                                                                                                                |
| `enums.ts`                         | §4.1                                                                                                                                                                          |
| `testing/fixtures.ts`              | `createUser(t, { role })` → `{ userId, asUser }` (tests only)                                                                                                                 |

### Convex functions

| Name                                                                                                                                       | Kind             | State                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | --------------------------------------------------------------------------- |
| `api.health.queries.ping` → `{ ok: true }`                                                                                                 | publicQuery      | real                                                                        |
| `api.switches.queries.publicState` → `{ registration, submitForm, mcp, sponsoring }`                                                       | publicQuery      | real                                                                        |
| `api.switches.mutations.set({ key, enabled, reason?, backlog? })`                                                                          | adminMutation    | real                                                                        |
| `internal.switches.queries.get({ key })`                                                                                                   | internalQuery    | real                                                                        |
| `internal.switches.cli.set({ key, enabled, reason?, backlog? })`                                                                           | internalMutation | real                                                                        |
| `internal.switches.backlog.processBatch({ key, mode, cursor? })` (`mode`: `BacklogMode \| "pause"`)                                        | internalMutation | real                                                                        |
| `api.accounts.queries.me({})` → `{ role, email? } \| null`                                                                                 | publicQuery      | real                                                                        |
| `api.accounts.mutations.setRole({ userId, role })`                                                                                         | adminMutation    | real                                                                        |
| `internal.accounts.cli.grantRole({ email, role })`                                                                                         | internalMutation | real                                                                        |
| `internal.accounts.mutations.reserveCodeEmail({ email, newAccount })`                                                                      | internalMutation | real                                                                        |
| `internal.sources.seed.run({})`                                                                                                            | internalMutation | real                                                                        |
| `internal.sources.cli.rotateIngestToken({ sourceKey })` → `{ token }`                                                                      | internalAction   | real                                                                        |
| `internal.sources.cli.setIngestTokenHash({ sourceKey, tokenHash })` (called by `rotateIngestToken` only)                                   | internalMutation | real                                                                        |
| `internal.sources.cli.revokeIngestToken({ sourceKey })`                                                                                    | internalMutation | real                                                                        |
| `internal.sources.queries.getIngestTokenHash({ sourceKey })` → `string \| null`                                                            | internalQuery    | real                                                                        |
| `internal.sources.crons.checkHealth({})`                                                                                                   | internalMutation | real                                                                        |
| `api.entries.queries.list` / `getBySlug` / `upcoming` / `search` (§10.2, all with `includeSiteOnly?`; `list` also `excludeNews?`, `sort?`) | publicQuery      | stub → 3.1                                                                  |
| `internal.entries.crons.expireFeatured({ cursor? })`, `internal.entries.crons.archivePastDeadline({ cursor? })`                            | internalMutation | stub → 3.1                                                                  |
| `internal.discord.actions.deliver({ outboxId })`                                                                                           | internalAction   | stub → 3.3                                                                  |
| `internal.discord.crons.retry({})`                                                                                                         | internalMutation | stub → 3.3                                                                  |
| `internal.extraction.actions.extract({ rawItemId })`                                                                                       | internalAction   | stub → 3.4; arguments and siblings in [ai-form-fill.md](ai-form-fill.md) §4 |
| `internal.ingest.mutations.ingestBatch({ sourceKey, items })`                                                                              | internalMutation | real                                                                        |
| `api.ingest.mutations.submit({ text, url? })`                                                                                              | userMutation     | **3.4 creates**                                                             |
| `ingestRaw` in `convex/ingest/core.ts`                                                                                                     | plain function   | real                                                                        |
| `internal.sources.cli.createSource({ key, name, kind, noCrosspost, newsSiteOnly, attribution? })`                                          | internalMutation | real                                                                        |
| `internal.sources.mutations.reportRun({ sourceKey, foundCount, error? })` (effects as `finish`, §7)                                        | internalMutation | real                                                                        |
| `internal.sources.queries.getRunState({ sourceKey })` (kind and the `start` answer's `enabled`)                                            | internalQuery    | real                                                                        |
| `internal.sources.queries.getHealthAlert({ sourceKey })` (name, last run, count, last good, error, admin e-mails)                          | internalQuery    | real                                                                        |
| `internal.sources.actions.sendHealthAlert({ sourceKey })`                                                                                  | internalAction   | real                                                                        |
| `internal.ingest.cli.eraseRawItem({ sourceKey, externalId })` → `{ state }`                                                                | internalMutation | real                                                                        |
| `api.auth.signIn`, `api.auth.signOut`, `api.auth.isAuthenticated`, `internal.auth.store`                                                   | Convex Auth      | real                                                                        |

`eraseRawItem` (scraper slice) keeps the row, moves `waiting_ai` and `manual` items to `discarded`, and does not touch the entry: withdraw the entry first.

### Frontend

Names from [list-and-moderation.md](list-and-moderation.md). None of them is built yet.

| File                    | Names                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `src/lib/dates.ts`      | Warsaw date and time ↔ timestamp, formatting (§9 of that file)                           |
| `src/lib/errors.ts`     | `errorCodeOf`                                                                            |
| `src/components/ui/`    | `Button` variants `secondary` and `danger`; `Textarea`, `Select`, `Field`, `PageHeading` |
| `src/app/router.tsx`    | array default export of `feature.tsx`, `links` (§11.1)                                   |
| `src/app/PanelPage.tsx` | role gate and panel menu                                                                 |

### Crons (`convex/crons.ts`)

`discord-retry` every 5 min; `entries-expire-featured` every 15 min;
`entries-archive-past-deadline` daily 03:00 UTC; `sources-health` daily 06:00 UTC
(`internal.sources.crons.checkHealth`).

### HTTP routes

`convex/http.ts`: Convex Auth routes, `POST /ingest`, `POST /ingest/run`. Vercel (`vercel.json`): `/api/mcp`, `/api/og`,
`/api/feed` (`/feed.xml`), `/api/ical` (`/events.ics`), `/api/sitemap` (`/sitemap.xml`).

### AI

`ENTRY_EXTRACTION_SCHEMA_NAME`, `EntryExtraction`; mock markers `[mock:error]`, `[mock:timeout]`,
`[mock:bad_response]`, `[mock:variant=irrelevant|lowconf|partial|doubtful|hostile]`.

### Switch keys

§6.2.

### Seeded source keys

`manual`, `form`, `startupywpolsce-wa`.

### Env vars

| Where          | Name                                                                                                                                                                        | Secret    | Used by                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------ |
| Convex         | `SITE_URL`                                                                                                                                                                  | no        | Convex Auth; links in Discord embeds |
| Convex         | `JWT_PRIVATE_KEY`, `JWKS`                                                                                                                                                   | key yes   | Convex Auth                          |
| Convex         | `EMAIL_PROVIDER`, `EMAIL_FROM`                                                                                                                                              | no        | `sendEmail`                          |
| Convex         | `EMAIL_API_KEY`                                                                                                                                                             | yes       | `sendEmail` (`resend`)               |
| Convex         | `DISCORD_BOT_TOKEN`                                                                                                                                                         | yes       | `deliver` (3.3)                      |
| Convex         | `AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`, `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`, `AI_STRUCTURED_MODE`, `AI_TEMPERATURE` and `AI_REASONING_EFFORT` (both optional) | key yes   | AI layer                             |
| Convex         | `AI_COST_PER_ITEM_USD` (optional)                                                                                                                                           | no        | backlog estimate                     |
| Vercel runtime | `CONVEX_URL`, `SITE_URL`                                                                                                                                                    | no        | `api/*`                              |
| Frontend       | `VITE_CONVEX_URL`, `VITE_COMMIT_SHA`                                                                                                                                        | no        | existing; source link                |
| wa-worker      | `KOMPAS_INGEST_URL`, `INGEST_TOKEN` (per-source token from `rotateIngestToken`, D16)                                                                                        | token yes | 4.1                                  |

No Convex env var holds an ingest token; tokens live hashed in `sources.ingestTokenHash` (D16).

### Constants

Repository URL `https://github.com/mkh63d/kwadratowy-kompas` (source link, MCP server info).

`convex/sources/crons.ts` holds `SOURCE_STALE_AFTER_MS` (8 days: how long an enabled scraper source may go without an
error-free run that found entries) and `HEALTH_ALERT_REPEAT_MS`, the 7-day interval between repeated stale-source alerts.

### Error codes

`unauthenticated`, `forbidden`, `switch_off`, `not_found`, `invalid`, `conflict`, `rate_limited`.
