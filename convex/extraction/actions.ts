import { v } from "convex/values";
import { internalAction } from "../_generated/server";
import { parseAIConfig } from "../ai/config";
import { getProvider } from "../ai/index";
import { AIProviderError } from "../ai/types";
import { appError } from "../lib/errors";
import { extractionRequest } from "./prompt";

// Convex provides process.env, but convex/tsconfig.json loads no Node types.
declare const process: { env: Record<string, string | undefined> };

// Stub: extraction is implemented by 3.4.
export const extract = internalAction({
  args: { rawItemId: v.id("rawItems") },
  returns: v.null(),
  handler: () => null,
});

const MAX_TEXT_LENGTH = 20_000;

export const AI_ENV_NAMES = [
  "AI_PROVIDER",
  "AI_BASE_URL",
  "AI_MODEL",
  "AI_API_KEY",
  "AI_TIMEOUT_MS",
  "AI_MAX_RETRIES",
  "AI_STRUCTURED_MODE",
  "AI_TEMPERATURE",
  "AI_REASONING_EFFORT",
];

// The Convex runtime lists no keys of process.env, so handing it to parseAIConfig whole
// would always select the mock. Each variable has to be read by name.
const readAIEnv = () =>
  Object.fromEntries(AI_ENV_NAMES.map((name) => [name, process.env[name]]));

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
  handler: async (_ctx, { text = SAMPLE_TEXT }) => {
    if (text.length > MAX_TEXT_LENGTH) {
      appError("invalid", `text is longer than ${MAX_TEXT_LENGTH} characters`);
    }
    const startedAt = Date.now();
    try {
      const provider = getProvider(parseAIConfig(readAIEnv()));
      const { data, usage } = await provider.generateStructuredOutput(
        extractionRequest(text),
      );
      return {
        ok: true as const,
        reply: wellFormed(data),
        ...(usage && { usage }),
        ms: Date.now() - startedAt,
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
