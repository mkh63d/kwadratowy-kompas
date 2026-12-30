/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accounts_auth from "../accounts/auth.js";
import type * as accounts_cli from "../accounts/cli.js";
import type * as accounts_mutations from "../accounts/mutations.js";
import type * as accounts_queries from "../accounts/queries.js";
import type * as accounts_tables from "../accounts/tables.js";
import type * as ai_config from "../ai/config.js";
import type * as ai_index from "../ai/index.js";
import type * as ai_mock from "../ai/mock.js";
import type * as ai_openaiCompatible from "../ai/openaiCompatible.js";
import type * as ai_schemas_entryExtraction from "../ai/schemas/entryExtraction.js";
import type * as ai_types from "../ai/types.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as discord_actions from "../discord/actions.js";
import type * as discord_crons from "../discord/crons.js";
import type * as discord_tables from "../discord/tables.js";
import type * as entries_crons from "../entries/crons.js";
import type * as entries_queries from "../entries/queries.js";
import type * as entries_tables from "../entries/tables.js";
import type * as extraction_actions from "../extraction/actions.js";
import type * as extraction_dateReading from "../extraction/dateReading.js";
import type * as extraction_mutations from "../extraction/mutations.js";
import type * as extraction_pacing from "../extraction/pacing.js";
import type * as extraction_prompt from "../extraction/prompt.js";
import type * as extraction_queries from "../extraction/queries.js";
import type * as extraction_run from "../extraction/run.js";
import type * as extraction_suggestion from "../extraction/suggestion.js";
import type * as health_queries from "../health/queries.js";
import type * as http from "../http.js";
import type * as ingest_cli from "../ingest/cli.js";
import type * as ingest_contract from "../ingest/contract.js";
import type * as ingest_core from "../ingest/core.js";
import type * as ingest_httpHandler from "../ingest/httpHandler.js";
import type * as ingest_mutations from "../ingest/mutations.js";
import type * as ingest_tables from "../ingest/tables.js";
import type * as lib_discordOutbox from "../lib/discordOutbox.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_entries from "../lib/entries.js";
import type * as lib_entryDates from "../lib/entryDates.js";
import type * as lib_enums from "../lib/enums.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_ingestToken from "../lib/ingestToken.js";
import type * as lib_moderationLog from "../lib/moderationLog.js";
import type * as lib_publicEntry from "../lib/publicEntry.js";
import type * as lib_random from "../lib/random.js";
import type * as lib_rawItems from "../lib/rawItems.js";
import type * as lib_roles from "../lib/roles.js";
import type * as lib_sources from "../lib/sources.js";
import type * as lib_switches from "../lib/switches.js";
import type * as lib_testing_fixtures from "../lib/testing/fixtures.js";
import type * as lib_visibility from "../lib/visibility.js";
import type * as moderation_contract from "../moderation/contract.js";
import type * as moderation_erased from "../moderation/erased.js";
import type * as moderation_mutations from "../moderation/mutations.js";
import type * as moderation_queries from "../moderation/queries.js";
import type * as moderation_tables from "../moderation/tables.js";
import type * as programs_tables from "../programs/tables.js";
import type * as sources_actions from "../sources/actions.js";
import type * as sources_cli from "../sources/cli.js";
import type * as sources_crons from "../sources/crons.js";
import type * as sources_mutations from "../sources/mutations.js";
import type * as sources_queries from "../sources/queries.js";
import type * as sources_seed from "../sources/seed.js";
import type * as sources_tables from "../sources/tables.js";
import type * as switches_backlog from "../switches/backlog.js";
import type * as switches_cli from "../switches/cli.js";
import type * as switches_mutations from "../switches/mutations.js";
import type * as switches_queries from "../switches/queries.js";
import type * as switches_tables from "../switches/tables.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "accounts/auth": typeof accounts_auth;
  "accounts/cli": typeof accounts_cli;
  "accounts/mutations": typeof accounts_mutations;
  "accounts/queries": typeof accounts_queries;
  "accounts/tables": typeof accounts_tables;
  "ai/config": typeof ai_config;
  "ai/index": typeof ai_index;
  "ai/mock": typeof ai_mock;
  "ai/openaiCompatible": typeof ai_openaiCompatible;
  "ai/schemas/entryExtraction": typeof ai_schemas_entryExtraction;
  "ai/types": typeof ai_types;
  auth: typeof auth;
  crons: typeof crons;
  "discord/actions": typeof discord_actions;
  "discord/crons": typeof discord_crons;
  "discord/tables": typeof discord_tables;
  "entries/crons": typeof entries_crons;
  "entries/queries": typeof entries_queries;
  "entries/tables": typeof entries_tables;
  "extraction/actions": typeof extraction_actions;
  "extraction/dateReading": typeof extraction_dateReading;
  "extraction/mutations": typeof extraction_mutations;
  "extraction/pacing": typeof extraction_pacing;
  "extraction/prompt": typeof extraction_prompt;
  "extraction/queries": typeof extraction_queries;
  "extraction/run": typeof extraction_run;
  "extraction/suggestion": typeof extraction_suggestion;
  "health/queries": typeof health_queries;
  http: typeof http;
  "ingest/cli": typeof ingest_cli;
  "ingest/contract": typeof ingest_contract;
  "ingest/core": typeof ingest_core;
  "ingest/httpHandler": typeof ingest_httpHandler;
  "ingest/mutations": typeof ingest_mutations;
  "ingest/tables": typeof ingest_tables;
  "lib/discordOutbox": typeof lib_discordOutbox;
  "lib/email": typeof lib_email;
  "lib/entries": typeof lib_entries;
  "lib/entryDates": typeof lib_entryDates;
  "lib/enums": typeof lib_enums;
  "lib/errors": typeof lib_errors;
  "lib/functions": typeof lib_functions;
  "lib/ingestToken": typeof lib_ingestToken;
  "lib/moderationLog": typeof lib_moderationLog;
  "lib/publicEntry": typeof lib_publicEntry;
  "lib/random": typeof lib_random;
  "lib/rawItems": typeof lib_rawItems;
  "lib/roles": typeof lib_roles;
  "lib/sources": typeof lib_sources;
  "lib/switches": typeof lib_switches;
  "lib/testing/fixtures": typeof lib_testing_fixtures;
  "lib/visibility": typeof lib_visibility;
  "moderation/contract": typeof moderation_contract;
  "moderation/erased": typeof moderation_erased;
  "moderation/mutations": typeof moderation_mutations;
  "moderation/queries": typeof moderation_queries;
  "moderation/tables": typeof moderation_tables;
  "programs/tables": typeof programs_tables;
  "sources/actions": typeof sources_actions;
  "sources/cli": typeof sources_cli;
  "sources/crons": typeof sources_crons;
  "sources/mutations": typeof sources_mutations;
  "sources/queries": typeof sources_queries;
  "sources/seed": typeof sources_seed;
  "sources/tables": typeof sources_tables;
  "switches/backlog": typeof switches_backlog;
  "switches/cli": typeof switches_cli;
  "switches/mutations": typeof switches_mutations;
  "switches/queries": typeof switches_queries;
  "switches/tables": typeof switches_tables;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
