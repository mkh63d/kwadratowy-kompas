import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { parseAIConfig } from "../ai/config";
import { getProvider } from "../ai/index";
import { AIProviderError } from "../ai/types";
import { suggestionValidator } from "../ingest/tables";
import { appError } from "../lib/errors";
import { extractionRequest } from "./prompt";
import { toSuggestion } from "./suggestion";

// Convex provides process.env, but convex/tsconfig.json loads no Node types.
declare const process: { env: Record<string, string | undefined> };

export const extract = internalAction({
  args: { rawItemId: v.id("rawItems"), claimedAt: v.number() },
  returns: v.null(),
  handler: async (ctx, run): Promise<null> => {
    const startedAt = Date.now();
    let model = { provider: "none", model: "none" };
    try {
      const input = await ctx.runQuery(
        internal.extraction.queries.getInput,
        run,
      );
      if (input === null) return null;

      const provider = getProvider(parseAIConfig(process.env));
      const info = provider.getProviderInfo();
      model = { provider: info.id, model: info.model };
      const { data, usage } = await provider.generateStructuredOutput(
        extractionRequest(input.text),
      );
      const result: string = await ctx.runMutation(
        internal.extraction.mutations.finish,
        {
          ...run,
          outcome: {
            ok: true,
            ...model,
            relevant: data.relevant,
            confidence: data.confidence,
            suggestion: toSuggestion(data, input),
          },
        },
      );
      console.info("Extraction finished", {
        rawItemId: run.rawItemId,
        result,
        ms: Date.now() - startedAt,
        ...usage,
      });
    } catch (error) {
      const errorCode =
        error instanceof AIProviderError ? error.code : "internal";
      let result = "not_stored";
      try {
        result = await ctx.runMutation(internal.extraction.mutations.finish, {
          ...run,
          outcome: { ok: false, ...model, errorCode },
        });
      } finally {
        // The error itself is not logged: it may quote the source text or the reply.
        console.warn("Extraction failed", {
          rawItemId: run.rawItemId,
          errorCode,
          result,
          ms: Date.now() - startedAt,
        });
      }
    }
    return null;
  },
});

const MAX_TEXT_LENGTH = 20_000;

export const SAMPLE_TEXT = `Rusza nabór do programu mikrograntów „Zielony Próg” dla młodych firm z Łodzi! Można dostać do 15 000 zł na pierwszy prototyp ekologicznego rozwiązania. Organizatorem jest Fundacja Przykładowy Most. Wnioski przyjmujemy do 14 marca, do godz. 16:00. Udział jest bezpłatny. Szczegóły i formularz: https://example.org/zielony-prog`;

// Convex cannot return a string with a lone surrogate, and a model can produce one.
const wellFormed = (reply: unknown): unknown =>
  JSON.parse(JSON.stringify(reply), (_key, value: unknown) =>
    typeof value === "string"
      ? value.replace(/\p{Surrogate}/gu, "\uFFFD")
      : value,
  );

const previewResult = v.union(
  v.object({
    ok: v.literal(true),
    reply: v.any(),
    suggestion: suggestionValidator,
    usage: v.optional(
      v.object({
        inputTokens: v.optional(v.number()),
        outputTokens: v.optional(v.number()),
      }),
    ),
    ms: v.number(),
  }),
  v.object({
    ok: v.literal(false),
    errorCode: v.string(),
    message: v.string(),
    ms: v.number(),
  }),
);

// Ignores the `ai` switch on purpose: it writes nothing and is needed before `ai` is on.
export const preview = internalAction({
  args: { text: v.optional(v.string()), receivedAt: v.optional(v.number()) },
  returns: previewResult,
  handler: async (_ctx, { text = SAMPLE_TEXT, receivedAt }) => {
    if (text.length > MAX_TEXT_LENGTH) {
      appError("invalid", `text is longer than ${MAX_TEXT_LENGTH} characters`);
    }
    const startedAt = Date.now();
    try {
      const provider = getProvider(parseAIConfig(process.env));
      const { data, usage } = await provider.generateStructuredOutput(
        extractionRequest(text),
      );
      const ms = Date.now() - startedAt;
      return {
        ok: true as const,
        reply: wellFormed(data),
        suggestion: toSuggestion(data, {
          text,
          referenceAt: receivedAt ?? startedAt,
        }),
        ...(usage && { usage }),
        ms,
      };
    } catch (error) {
      // Only AIProviderError messages are known to hold no key, prompt or reply.
      const known = error instanceof AIProviderError;
      return {
        ok: false as const,
        errorCode: known ? error.code : "internal",
        message: known ? error.message : "Unexpected error",
        ms: Date.now() - startedAt,
      };
    }
  },
});
