import { describe, expect, it } from "vitest";
import { parseAIConfig } from "./config";
import { AIProviderError } from "./types";

const SECRET = "sk-super-secret-value-123";
const valid = {
  AI_PROVIDER: "openai-compatible",
  AI_BASE_URL: "https://ai.test.invalid/v1",
  AI_MODEL: "bielik",
  AI_API_KEY: SECRET,
};

function failure(env: Record<string, string | undefined>): AIProviderError {
  try {
    parseAIConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(AIProviderError);
    return error as AIProviderError;
  }
  throw new Error("expected parseAIConfig to throw");
}

describe("parseAIConfig", () => {
  it("defaults to the mock provider", () => {
    expect(parseAIConfig({})).toEqual({ provider: "mock" });
    expect(parseAIConfig({ AI_PROVIDER: "" })).toEqual({ provider: "mock" });
    expect(parseAIConfig({ AI_PROVIDER: "mock" })).toEqual({
      provider: "mock",
    });
  });

  // The Convex runtime answers process.env reads by name but lists no keys.
  it("reads every variable from an env that lists no keys", () => {
    const values: Record<string, string> = {
      ...valid,
      AI_TIMEOUT_MS: "5000",
      AI_MAX_RETRIES: "0",
      AI_STRUCTURED_MODE: "prompt",
      AI_TEMPERATURE: "0.3",
      AI_REASONING_EFFORT: "low",
    };
    const env = new Proxy<Record<string, string>>(
      {},
      { get: (_, name: string) => values[name] },
    );
    expect(Object.keys(env)).toEqual([]);
    expect(parseAIConfig(env)).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://ai.test.invalid/v1",
      model: "bielik",
      apiKey: SECRET,
      timeoutMs: 5000,
      maxRetries: 0,
      structuredMode: "prompt",
      temperature: 0.3,
      reasoningEffort: "low",
    });
  });

  it("applies defaults for openai-compatible", () => {
    expect(parseAIConfig(valid)).toEqual({
      provider: "openai-compatible",
      baseUrl: "https://ai.test.invalid/v1",
      model: "bielik",
      apiKey: SECRET,
      timeoutMs: 20000,
      maxRetries: 1,
      structuredMode: "json_schema",
    });
  });

  it("reads overrides", () => {
    const config = parseAIConfig({
      ...valid,
      AI_TIMEOUT_MS: "5000",
      AI_MAX_RETRIES: "0",
      AI_STRUCTURED_MODE: "prompt",
    });
    expect(config).toMatchObject({
      timeoutMs: 5000,
      maxRetries: 0,
      structuredMode: "prompt",
    });
  });

  it("leaves temperature and reasoning effort out when unset or empty", () => {
    for (const env of [
      valid,
      { ...valid, AI_TEMPERATURE: "", AI_REASONING_EFFORT: "" },
    ]) {
      expect(parseAIConfig(env)).not.toHaveProperty("temperature");
      expect(parseAIConfig(env)).not.toHaveProperty("reasoningEffort");
    }
  });

  it.each([
    ["0", 0],
    ["0.3", 0.3],
    ["1", 1],
  ])("reads AI_TEMPERATURE=%s", (value, temperature) => {
    expect(parseAIConfig({ ...valid, AI_TEMPERATURE: value })).toMatchObject({
      temperature,
    });
  });

  it.each(["none", "minimal", "low", "medium", "high", "xhigh", "max"])(
    "reads AI_REASONING_EFFORT=%s",
    (value) => {
      expect(
        parseAIConfig({ ...valid, AI_REASONING_EFFORT: value }),
      ).toMatchObject({ reasoningEffort: value });
    },
  );

  it.each(["AI_BASE_URL", "AI_MODEL", "AI_API_KEY"])(
    "reports missing %s as config error",
    (name) => {
      const env: Record<string, string | undefined> = { ...valid };
      delete env[name];
      const error = failure(env);
      expect(error.code).toBe("config");
      expect(error.retryable).toBe(false);
      expect(error.message).toContain(name);
    },
  );

  it("rejects an unknown provider", () => {
    const error = failure({ AI_PROVIDER: "other", AI_API_KEY: SECRET });
    expect(error.code).toBe("config");
    expect(error.message).toContain("AI_PROVIDER");
    expect(error.message).not.toContain(SECRET);
  });

  it.each(["not a url", "ftp://ai.test.invalid", "ai.test.invalid/v1"])(
    "rejects bad URL %s",
    (url) => {
      const error = failure({ ...valid, AI_BASE_URL: url });
      expect(error.code).toBe("config");
      expect(error.message).toContain("AI_BASE_URL");
    },
  );

  it.each([
    "http://localhost:8000/v1",
    "http://127.0.0.1:8000/v1",
    "https://ai.test.invalid",
  ])("accepts %s", (url) => {
    expect(parseAIConfig({ ...valid, AI_BASE_URL: url })).toMatchObject({
      baseUrl: url,
    });
  });

  it.each([
    "http://ai.test.invalid/v1",
    "http://10.0.0.5/v1",
    "http://localhost.evil.test/v1",
  ])("rejects plain http for non-loopback host %s", (url) => {
    expect(failure({ ...valid, AI_BASE_URL: url }).code).toBe("config");
  });

  it.each([
    ["AI_TIMEOUT_MS", "0"],
    ["AI_TIMEOUT_MS", "abc"],
    ["AI_MAX_RETRIES", "-1"],
    ["AI_MAX_RETRIES", "1.5"],
    ["AI_STRUCTURED_MODE", "xml"],
    ["AI_TEMPERATURE", "-0.1"],
    ["AI_TEMPERATURE", "1.1"],
    ["AI_TEMPERATURE", "warm"],
    ["AI_TEMPERATURE", " "],
    ["AI_REASONING_EFFORT", "extreme"],
  ])("rejects %s=%s", (name, value) => {
    const error = failure({ ...valid, [name]: value });
    expect(error.code).toBe("config");
    expect(error.message).toContain(name);
  });

  it("rejects URLs with credentials without echoing them", () => {
    const error = failure({
      ...valid,
      AI_BASE_URL: "https://user:hunter2@ai.test.invalid/v1",
    });
    expect(error.code).toBe("config");
    expect(error.message).toContain("AI_BASE_URL");
    expect(error.message).not.toContain("hunter2");
    expect(error.message).not.toContain("ai.test.invalid");
  });

  it("accepts the upper bounds for timeout and retries", () => {
    expect(
      parseAIConfig({
        ...valid,
        AI_TIMEOUT_MS: "120000",
        AI_MAX_RETRIES: "3",
      }),
    ).toMatchObject({ timeoutMs: 120000, maxRetries: 3 });
  });

  it.each([
    ["AI_TIMEOUT_MS", "120001"],
    ["AI_MAX_RETRIES", "4"],
  ])("rejects %s=%s above the cap", (name, value) => {
    const error = failure({ ...valid, [name]: value });
    expect(error.code).toBe("config");
    expect(error.message).toContain(name);
  });

  it("never puts the API key in an error message", () => {
    const envs = [
      { ...valid, AI_BASE_URL: "http://ai.test.invalid" },
      { ...valid, AI_MODEL: undefined },
      { ...valid, AI_TIMEOUT_MS: SECRET },
      { ...valid, AI_STRUCTURED_MODE: SECRET },
      { ...valid, AI_TEMPERATURE: SECRET },
      { ...valid, AI_REASONING_EFFORT: SECRET },
      { ...valid, AI_BASE_URL: SECRET },
    ];
    for (const env of envs) {
      const error = failure(env);
      expect(error.message).not.toContain(SECRET);
      expect(String(error.stack)).not.toContain(SECRET);
    }
  });
});
