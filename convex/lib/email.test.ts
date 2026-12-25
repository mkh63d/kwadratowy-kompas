import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendEmail } from "./email";

const KEY = "fake-key";
const email = {
  to: "jan@example.com",
  subject: "Twój kod",
  text: "Kod: 12345678",
};

const fetchMock = vi.fn<typeof fetch>();
const log = vi.spyOn(console, "log");

function useResend() {
  vi.stubEnv("EMAIL_PROVIDER", "resend");
  vi.stubEnv("EMAIL_API_KEY", KEY);
  vi.stubEnv("EMAIL_FROM", "Kompas <noreply@example.com>");
}

async function failure() {
  try {
    await sendEmail(email);
  } catch (error) {
    return error as Error & { code: string };
  }
  throw new Error("expected rejection");
}

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response("{}"));
  log.mockReset().mockImplementation(() => {});
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("log provider", () => {
  beforeEach(() => {
    vi.stubEnv("SITE_URL", "http://localhost:5173");
  });

  it.each(["http://127.0.0.1:5173", "http://[::1]:5173", "https://localhost"])(
    "logs when SITE_URL is %s",
    async (site) => {
      vi.stubEnv("SITE_URL", site);
      await sendEmail(email);
      expect(log).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [undefined, undefined],
    ["log", undefined],
    ["log", ""],
    ["log", "localhost:5173"],
    ["log", "https://app.example.com"],
    ["log", "http://localhost.example.com"],
    [undefined, "https://app.example.com"],
  ])(
    "with EMAIL_PROVIDER %j refuses SITE_URL %j without printing anything",
    async (provider, site) => {
      vi.stubEnv("EMAIL_PROVIDER", provider);
      vi.stubEnv("SITE_URL", site);
      const error = await failure();
      expect(error).toMatchObject({ name: "EmailError", code: "config" });
      expect(error.message).toContain("EMAIL_PROVIDER");
      expect(error.message).toContain("SITE_URL");
      expect(error.message).not.toContain("12345678");
      expect(error.message).not.toContain("jan");
      expect(log).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "", "log"])(
    "logs without a network call when EMAIL_PROVIDER is %j",
    async (provider) => {
      vi.stubEnv("EMAIL_PROVIDER", provider);
      await sendEmail(email);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledExactlyOnceWith(
        "[email:log] to=j***@example.com subject=Twój kod\nKod: 12345678",
      );
    },
  );

  it("masks a recipient without an @ entirely", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "log");
    await sendEmail({ ...email, to: "jan" });
    expect(log.mock.calls[0]?.[0]).toContain("to=j*** subject=");
  });
});

describe("resend provider", () => {
  beforeEach(() => {
    useResend();
    vi.stubEnv("SITE_URL", "https://app.example.com");
  });

  it("posts the message with bearer auth and logs nothing", async () => {
    await sendEmail(email);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      from: "Kompas <noreply@example.com>",
      ...email,
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(log).not.toHaveBeenCalled();
  });

  it.each([401, 429, 500])(
    "turns HTTP %i into a typed error without the key or the body",
    async (status) => {
      fetchMock.mockResolvedValue(
        new Response(`bad ${KEY} ${email.to}`, { status }),
      );
      const error = await failure();
      expect(error).toMatchObject({
        name: "EmailError",
        code: "unavailable",
        message: `Resend rejected the e-mail (HTTP ${status})`,
      });
      expect(error.cause).toBeUndefined();
    },
  );

  it("drops the cause of a network error", async () => {
    fetchMock.mockRejectedValue(new TypeError(`bad header Bearer ${KEY}`));
    const error = await failure();
    expect(error).toMatchObject({
      code: "unavailable",
      message: "Resend is unreachable",
    });
    expect(error.cause).toBeUndefined();
  });

  it.each(["EMAIL_API_KEY", "EMAIL_FROM"])(
    "fails with a config error when %s is unset",
    async (name) => {
      vi.stubEnv(name, "");
      const error = await failure();
      expect(error).toMatchObject({
        code: "config",
        message: `${name} is required for resend`,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

it("rejects an unknown provider with a config error", async () => {
  useResend();
  vi.stubEnv("EMAIL_PROVIDER", "smtp");
  expect(await failure()).toMatchObject({ name: "EmailError", code: "config" });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});
