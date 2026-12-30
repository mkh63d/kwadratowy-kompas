import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createMockProvider } from "./mock";
import {
  ENTRY_EXTRACTION_SCHEMA_NAME,
  EntryExtraction,
} from "./schemas/entryExtraction";
import { AIProviderError } from "./types";

const summarySchema = z.object({
  summary: z.string(),
  keyPoints: z.array(z.string()),
});

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as AIProviderError;
  }
  throw new Error("expected rejection");
}

describe("mock provider", () => {
  const provider = createMockProvider();

  it("returns canned Polish text with provider metadata", async () => {
    const result = await provider.generateText({
      prompt: "Spotkanie z zespołem w sprawie budżetu",
    });
    expect(result.provider).toBe("mock");
    expect(result.model).toBe("mock");
    expect(result.text).toContain("Podsumowanie");
    expect(result.text).toContain("Spotkanie z zespołem w");
  });

  it("is deterministic for the same input", async () => {
    const a = await provider.generateText({ prompt: "to samo" });
    const b = await createMockProvider().generateText({ prompt: "to samo" });
    expect(a).toEqual(b);
    const s1 = await provider.generateStructuredOutput({
      prompt: "x",
      schema: summarySchema,
      schemaName: "summary",
    });
    const s2 = await provider.generateStructuredOutput({
      prompt: "x",
      schema: summarySchema,
      schemaName: "summary",
    });
    expect(s1).toEqual(s2);
  });

  it("derives text from the input", async () => {
    const a = await provider.generateText({ prompt: "krótki" });
    const b = await provider.generateText({
      prompt: "zupełnie inny, dłuższy tekst",
    });
    expect(a.text).not.toBe(b.text);
  });

  it("forces an unavailable error with [mock:error]", async () => {
    const error = await failure(
      provider.generateText({ prompt: "[mock:error] cokolwiek" }),
    );
    expect(error).toBeInstanceOf(AIProviderError);
    expect(error.code).toBe("unavailable");
    expect(error.retryable).toBe(true);
  });

  it("forces a timeout with [mock:timeout]", async () => {
    const error = await failure(
      provider.generateText({ prompt: "[mock:timeout]" }),
    );
    expect(error.code).toBe("timeout");
  });

  it("applies scenarios to structured output too", async () => {
    const error = await failure(
      provider.generateStructuredOutput({
        prompt: "[mock:error]",
        schema: summarySchema,
        schemaName: "summary",
      }),
    );
    expect(error.code).toBe("unavailable");
  });

  it("returns the summary fixture validated by the schema", async () => {
    const result = await provider.generateStructuredOutput({
      prompt: "x",
      schema: summarySchema,
      schemaName: "summary",
    });
    expect(result.data.summary.length).toBeGreaterThan(0);
    expect(result.data.keyPoints.length).toBeGreaterThan(0);
    expect(result.provider).toBe("mock");
  });

  it("rejects an unknown schemaName with a config error", async () => {
    const error = await failure(
      provider.generateStructuredOutput({
        prompt: "x",
        schema: z.object({}),
        schemaName: "nope",
      }),
    );
    expect(error.code).toBe("config");
    expect(error.retryable).toBe(false);
  });

  it("does not resolve inherited names like toString as fixtures", async () => {
    const error = await failure(
      provider.generateStructuredOutput({
        prompt: "x",
        schema: z.unknown(),
        schemaName: "toString",
      }),
    );
    expect(error.code).toBe("config");
  });

  it("reports bad_response when the fixture fails the given schema", async () => {
    const error = await failure(
      provider.generateStructuredOutput({
        prompt: "x",
        schema: z.object({ other: z.number() }),
        schemaName: "summary",
      }),
    );
    expect(error.code).toBe("bad_response");
  });

  it("exposes fixed provider info", () => {
    expect(provider.getProviderInfo()).toEqual({ id: "mock", model: "mock" });
  });
});

describe("mock provider markers", () => {
  const provider = createMockProvider();
  const wrapped = (marker: string) =>
    `Wyciągnij dane z tekstu.\n\n${marker} Nabór wniosków`;

  function extract(prompt: string) {
    return provider.generateStructuredOutput({
      prompt,
      schema: EntryExtraction,
      schemaName: ENTRY_EXTRACTION_SCHEMA_NAME,
    });
  }

  it("returns a relevant Łódź grant without a marker", async () => {
    const { data } = await extract("Nabór wniosków");
    expect(data).toMatchObject({
      relevant: true,
      type: "dofinansowanie",
      location: "Łódź",
    });
  });

  it.each([
    { variant: "irrelevant", relevant: false, confidence: 0.9 },
    { variant: "lowconf", relevant: false, confidence: 0.4 },
    { variant: "partial", relevant: true, confidence: 0.8 },
    { variant: "doubtful", relevant: true, confidence: 0.7 },
    { variant: "hostile", relevant: true, confidence: 0.99 },
  ])(
    "selects the $variant fixture from a marker inside the prompt",
    async ({ variant, relevant, confidence }) => {
      const { data } = await extract(wrapped(`[mock:variant=${variant}]`));
      expect(data).toMatchObject({ relevant, confidence, deadline: null });
    },
  );

  it("gives a date without a year and an unsure field in doubtful", async () => {
    const { data } = await extract("[mock:variant=doubtful]");
    expect(data.startsAt).toMatchObject({ year: null, month: 1, day: 16 });
    expect(data.unsure).toEqual(["location"]);
    expect(data.location).not.toBeNull();
  });

  it("gives HTML, a link and an amount to distrust in hostile", async () => {
    const { data } = await extract("[mock:variant=hostile]");
    expect(data.title).toContain("<img");
    expect(data.url).toMatch(/^https:\/\/example\.org\//);
    expect(data.amountText).not.toBeNull();
  });

  it("does not quote the prompt for an unknown variant", async () => {
    const error = await failure(extract("[mock:variant=Jan Przykładowy]"));
    expect(error.message).not.toContain("Przykładowy");
  });

  it.each([
    { marker: "[mock:error]", code: "unavailable" },
    { marker: "[mock:timeout]", code: "timeout" },
    { marker: "[mock:bad_response]", code: "bad_response" },
    { marker: "[mock:variant=nope]", code: "config" },
  ])("fails with $code for $marker inside the prompt", async (scenario) => {
    const error = await failure(extract(wrapped(scenario.marker)));
    expect(error).toBeInstanceOf(AIProviderError);
    expect(error.code).toBe(scenario.code);
  });

  it("reports bad_response for the marker on another object schema", async () => {
    const error = await failure(
      provider.generateStructuredOutput({
        prompt: wrapped("[mock:bad_response]"),
        schema: summarySchema,
        schemaName: "summary",
      }),
    );
    expect(error.code).toBe("bad_response");
  });

  it("has no extraction variants for other schemas", async () => {
    const error = await failure(
      provider.generateStructuredOutput({
        prompt: "[mock:variant=partial]",
        schema: summarySchema,
        schemaName: "summary",
      }),
    );
    expect(error.code).toBe("config");
  });
});
