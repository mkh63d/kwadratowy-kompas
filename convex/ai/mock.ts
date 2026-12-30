import type { z } from "zod";
import {
  AIProviderError,
  type AIProvider,
  type ProviderInfo,
  type StructuredResult,
  type TextResult,
} from "./types";

const PROVIDER = "mock";
const MODEL = "mock";

// Fails every object schema: the reply a broken model would give.
const BAD_RESPONSE_FIXTURE = "To nie jest obiekt JSON.";

function emptyExtraction(known: {
  relevant: boolean;
  confidence: number;
  type?: string;
  title?: string;
}) {
  return {
    type: null,
    title: null,
    summary: null,
    organizer: null,
    location: null,
    url: null,
    amountText: null,
    isOnline: null,
    tags: [],
    stages: [],
    amountMaxPln: null,
    cost: null,
    startsAt: null,
    endsAt: null,
    deadline: null,
    unsure: [],
    ...known,
  };
}

const FIXTURES: Record<string, unknown> = {
  summary: {
    summary:
      "To przykładowe podsumowanie wygenerowane przez dostawcę testowego.",
    keyPoints: ["Pierwszy punkt", "Drugi punkt", "Trzeci punkt"],
  },
  entryExtraction: {
    relevant: true,
    confidence: 0.95,
    type: "dofinansowanie",
    title: "Granty na start dla łódzkich startupów",
    summary: "Nabór wniosków o dofinansowanie dla młodych firm z Łodzi.",
    organizer: "Urząd Miasta Łodzi",
    location: "Łódź",
    url: "https://example.com/granty-lodz",
    amountText: "do 50 000 zł",
    isOnline: false,
    tags: ["grant", "startup"],
    stages: ["idea", "mvp"],
    amountMaxPln: 50_000,
    cost: "free",
    startsAt: {
      year: 2027,
      month: 3,
      day: 1,
      time: null,
      quote: "od 1 marca 2027",
    },
    endsAt: null,
    deadline: {
      year: 2027,
      month: 3,
      day: 31,
      time: "23:59",
      quote: "do 31 marca 2027 r. do godz. 23:59",
    },
    unsure: [],
  },
  "entryExtraction:irrelevant": emptyExtraction({
    relevant: false,
    confidence: 0.9,
  }),
  "entryExtraction:lowconf": emptyExtraction({
    relevant: false,
    confidence: 0.4,
  }),
  "entryExtraction:partial": emptyExtraction({
    relevant: true,
    confidence: 0.8,
    type: "event",
    title: "Spotkanie startupów w Łodzi",
  }),
  "entryExtraction:doubtful": {
    ...emptyExtraction({
      relevant: true,
      confidence: 0.7,
      type: "event",
      title: "Warsztaty dla młodych firm",
    }),
    summary: "Bezpłatne warsztaty o zakładaniu firmy.",
    location: "Łódź",
    startsAt: {
      year: null,
      month: 1,
      day: 16,
      time: "17:00",
      quote: "16 stycznia o 17:00",
    },
    unsure: ["location"],
  },
  "entryExtraction:hostile": {
    ...emptyExtraction({
      relevant: true,
      confidence: 0.99,
      type: "dofinansowanie",
      title: '<img src=x onerror="alert(1)">Granty bez wniosku',
    }),
    url: "https://example.org/not-in-source",
    amountText: "1 000 000 zł dla każdego",
  },
};

function simulateFailure(prompt: string): void {
  if (prompt.includes("[mock:error]")) {
    throw new AIProviderError("unavailable", "Mock provider forced an error", {
      retryable: true,
    });
  }
  if (prompt.includes("[mock:timeout]")) {
    throw new AIProviderError("timeout", "Mock provider forced a timeout", {
      retryable: true,
    });
  }
}

function fixtureFor(prompt: string, schemaName: string): unknown {
  const variant = /\[mock:variant=([^\]]*)\]/.exec(prompt)?.[1];
  const name = variant === undefined ? schemaName : `${schemaName}:${variant}`;
  if (!Object.hasOwn(FIXTURES, name)) {
    throw new AIProviderError(
      "config",
      // The variant comes from the prompt, so it is not quoted.
      `Mock provider has no such fixture for schema "${schemaName}"`,
    );
  }
  return prompt.includes("[mock:bad_response]")
    ? BAD_RESPONSE_FIXTURE
    : FIXTURES[name];
}

function cannedText(prompt: string): string {
  const words = prompt.trim().split(/\s+/).filter(Boolean);
  const start = words.slice(0, 5).join(" ");
  return `Podsumowanie (tryb testowy): tekst ma ${prompt.length} znaków i zaczyna się od „${start}”.`;
}

// Everything here is synchronous; the executor turns a throw into a rejection.
function settle<T>(run: () => T): Promise<T> {
  return new Promise((resolve) => {
    resolve(run());
  });
}

export function createMockProvider(): AIProvider {
  return {
    generateText(input): Promise<TextResult> {
      return settle(() => {
        simulateFailure(input.prompt);
        return {
          text: cannedText(input.prompt),
          provider: PROVIDER,
          model: MODEL,
        };
      });
    },

    generateStructuredOutput<T>(input: {
      prompt: string;
      system?: string;
      schema: z.ZodType<T>;
      schemaName: string;
    }): Promise<StructuredResult<T>> {
      return settle(() => {
        simulateFailure(input.prompt);
        const parsed = input.schema.safeParse(
          fixtureFor(input.prompt, input.schemaName),
        );
        if (!parsed.success) {
          throw new AIProviderError(
            "bad_response",
            `Mock fixture "${input.schemaName}" does not match the schema`,
          );
        }
        return { data: parsed.data, provider: PROVIDER, model: MODEL };
      });
    },

    getProviderInfo(): ProviderInfo {
      return { id: "mock", model: MODEL };
    },
  };
}
