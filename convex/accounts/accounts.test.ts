import { Password } from "@convex-dev/auth/providers/Password";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexAuth } from "@convex-dev/auth/server";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { api, internal } from "../_generated/api";
import * as authModule from "../auth";
import type { Id } from "../_generated/dataModel";
import type { Role } from "../lib/enums";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";

vi.mock("@convex-dev/auth/server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@convex-dev/auth/server")>();
  return { ...actual, convexAuth: vi.fn(actual.convexAuth) };
});

// Real scrypt takes seconds under coverage, so the tests swap in a cheap hash.
vi.mock("@convex-dev/auth/providers/Password", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@convex-dev/auth/providers/Password")
    >();
  const cheapHash = (secret: string) => [...secret].reverse().join("");
  return {
    Password: vi.fn((config: Parameters<typeof actual.Password>[0]) =>
      actual.Password({
        ...config,
        crypto: {
          hashSecret: (secret) => Promise.resolve(cheapHash(secret)),
          verifySecret: (secret, hash) =>
            Promise.resolve(cheapHash(secret) === hash),
        },
      }),
    ),
  };
});

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const EMAIL = "jan@example.com";
const PASSWORD = "correct horse";
const NEW_PASSWORD = "battery staple";
const WRONG_PASSWORD = "wrong password";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const OTHER_EMAIL = "ola@example.com";
const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;

type T = ReturnType<typeof setup>;
type Params = Record<string, unknown>;

const authConfig = vi.mocked(convexAuth).mock.calls[0]?.[0];
const passwordConfig = vi.mocked(Password).mock.calls[0]?.[0];
const sentCodes: string[] = [];
let consoleOutput: string[] = [];
let jwtKey = "";

function setup() {
  const t = convexTest(schema, modules);
  rateLimiterTest.register(t);
  return t;
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const label = "PRIVATE KEY";
  const body = btoa(String.fromCharCode(...new Uint8Array(pkcs8)));
  jwtKey = `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----`;
});

beforeEach(() => {
  // Only Date is faked: password hashing and the test backend need real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("SITE_URL", "http://localhost:5173");
  vi.stubEnv("CONVEX_SITE_URL", "http://localhost:3211");
  vi.stubEnv("JWT_PRIVATE_KEY", jwtKey);
  vi.stubEnv("EMAIL_PROVIDER", "resend");
  vi.stubEnv("EMAIL_API_KEY", "fake-key");
  vi.stubEnv("EMAIL_FROM", "noreply@example.com");
  sentCodes.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init: { body: string }) => {
      const { to, text } = JSON.parse(init.body) as {
        to: string;
        text: string;
      };
      expect([EMAIL, OTHER_EMAIL]).toContain(to);
      sentCodes.push(/\b\d{8}\b/.exec(text)?.[0] ?? "no code");
      return Promise.resolve(new Response("{}"));
    }),
  );
  consoleOutput = [];
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleOutput.push(args.map(String).join(" "));
    });
  }
});

afterEach(() => {
  const output = consoleOutput.join("\n");
  for (const secret of [
    ...sentCodes,
    PASSWORD,
    NEW_PASSWORD,
    WRONG_PASSWORD,
    jwtKey,
  ]) {
    expect(output.includes(secret), "a secret reached the console").toBe(false);
  }
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function lastCode() {
  const code = sentCodes.at(-1);
  if (code === undefined) throw new Error("no code was sent");
  return code;
}

// Differs from the given code in the first digit.
function wrongCode(code: string) {
  return `${(Number(code[0]) + 1) % 10}${code.slice(1)}`;
}

function setRegistration(t: T, enabled: boolean) {
  return t.mutation(internal.switches.cli.set, {
    key: "registration",
    enabled,
  });
}

function call(t: T, flow: string, params: Params = {}) {
  return t.action(api.auth.signIn, {
    provider: "password",
    params: { flow, email: EMAIL, ...params },
  });
}

const signUp = (t: T, password: unknown = PASSWORD) =>
  call(t, "signUp", { password });
const signIn = (t: T, password = PASSWORD) => call(t, "signIn", { password });
const verify = (t: T, code: string, password = PASSWORD) =>
  call(t, "email-verification", { code, password });
const resetPassword = (t: T, code: string, newPassword = NEW_PASSWORD) =>
  call(t, "reset-verification", { code, newPassword });

async function openRegistration() {
  const t = setup();
  await setRegistration(t, true);
  return t;
}

async function withVerifiedUser() {
  const t = await openRegistration();
  await signUp(t);
  await verify(t, lastCode());
  return t;
}

async function repeat(times: number, attempt: () => Promise<unknown>) {
  for (let i = 0; i < times; i++) await expect(attempt()).rejects.toThrow();
}

function rows(t: T) {
  return t.run(async (ctx) => ({
    users: await ctx.db.query("users").collect(),
    profiles: await ctx.db.query("profiles").collect(),
    accounts: await ctx.db.query("authAccounts").collect(),
    sessions: await ctx.db.query("authSessions").collect(),
    codes: await ctx.db.query("authVerificationCodes").collect(),
    roleLog: await ctx.db.query("roleLog").collect(),
  }));
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const error: unknown = await promise.then(
    () => new Error("expected the call to be rejected"),
    (caught: unknown) => caught,
  );
  return error as Error;
}

async function errorCode(promise: Promise<unknown>) {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data.code;
}

async function expectUnconfirmed(t: T) {
  const { users, accounts, sessions } = await rows(t);
  expect(users[0]).not.toHaveProperty("emailVerificationTime");
  expect(accounts[0]).not.toHaveProperty("emailVerified");
  expect(sessions).toStrictEqual([]);
}

const signedIn = {
  tokens: {
    token: expect.any(String) as string,
    refreshToken: expect.any(String) as string,
  },
};
const notSignedIn = { tokens: null };

describe("sign-up", () => {
  it("creates one user profile and no session until the code is confirmed", async () => {
    const t = await openRegistration();

    expect(await signUp(t)).toEqual(notSignedIn);

    const { users, profiles, sessions, codes } = await rows(t);
    expect(users).toHaveLength(1);
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ userId: users[0]?._id, role: "user" });
    expect(sessions).toStrictEqual([]);
    expect(sentCodes).toHaveLength(1);
    expect(JSON.stringify(codes)).not.toContain(lastCode());

    expect(await signIn(t)).toEqual(notSignedIn);
    expect((await rows(t)).sessions).toStrictEqual([]);

    expect(await verify(t, lastCode())).toEqual(signedIn);
  });

  it("keeps exactly one profile after further sign-ins", async () => {
    const t = await withVerifiedUser();
    expect(await signIn(t)).toEqual(signedIn);
    expect(await signIn(t)).toEqual(signedIn);
    expect(await signUp(t)).toEqual(signedIn);

    const { users, profiles } = await rows(t);
    expect(users).toHaveLength(1);
    expect(profiles).toHaveLength(1);
  });

  it("is rejected while registration is off and leaves nothing behind", async () => {
    const t = setup();
    expect(await errorCode(signUp(t))).toBe("switch_off");
    const { users, profiles, accounts, codes } = await rows(t);
    expect({ users, profiles, accounts, codes }).toStrictEqual({
      users: [],
      profiles: [],
      accounts: [],
      codes: [],
    });
    expect(sentCodes).toStrictEqual([]);
  });

  it("keeps sign-in and reset working for existing users while registration is off", async () => {
    const t = await withVerifiedUser();
    await setRegistration(t, false);
    expect(await signIn(t)).toEqual(signedIn);
    await call(t, "reset");
    expect(await resetPassword(t, lastCode())).toEqual(signedIn);
  });

  it.each([
    ["9 characters", "a".repeat(9)],
    ["9 emoji (18 UTF-16 units)", "🔑".repeat(9)],
    ["a missing password", undefined],
  ])("rejects %s", async (_name, password) => {
    const t = await openRegistration();
    expect(
      await errorCode(call(t, "signUp", password ? { password } : {})),
    ).toBe("invalid");
    expect((await rows(t)).users).toStrictEqual([]);
  });

  it("accepts a password of exactly 10 characters", async () => {
    const t = await openRegistration();
    await signUp(t, "a".repeat(10));
    expect((await rows(t)).users).toHaveLength(1);
  });

  it.each([
    { email: undefined, password: PASSWORD },
    { email: EMAIL, password: [PASSWORD] },
    { email: { address: EMAIL }, password: PASSWORD },
  ])("rejects malformed credentials without quoting them", async (params) => {
    const t = await openRegistration();
    const given = Object.fromEntries(
      Object.entries(params).filter(([, value]) => value !== undefined),
    );
    const error = await rejection(
      t.action(api.auth.signIn, {
        provider: "password",
        params: { flow: "signUp", ...given },
      }),
    );
    expect(error).toBeInstanceOf(ConvexError);
    expect(error.message).toContain("Malformed credentials");
    expect(error.message).not.toContain(PASSWORD);
  });

  it.each(["", "nonsense", "admin@example.com <jan@example.com>"])(
    "rejects the address %j",
    async (email) => {
      const t = await openRegistration();
      expect(
        await errorCode(call(t, "signUp", { email, password: PASSWORD })),
      ).toBe("invalid");
      expect((await rows(t)).users).toStrictEqual([]);
    },
  );

  it("answers a too short password the same way for a known address", async () => {
    const t = await withVerifiedUser();
    expect(await errorCode(signUp(t, "a".repeat(9)))).toBe("invalid");
  });

  it("does not let clients use the code provider directly", async () => {
    const t = await openRegistration();
    await expect(
      t.action(api.auth.signIn, {
        provider: "email",
        params: { email: EMAIL },
      }),
    ).rejects.toThrow("not configured");
    expect((await rows(t)).users).toStrictEqual([]);
  });
});

describe("login input", () => {
  it("treats spellings of one address as one account in every flow", async () => {
    const t = await openRegistration();
    const as = (email: string, flow: string, params: Params = {}) =>
      call(t, flow, { email, ...params });
    const password = PASSWORD;

    await as(" Jan@Example.com ", "signUp", { password });
    const code = lastCode();
    expect(
      await as("JAN@example.com", "email-verification", { code, password }),
    ).toEqual(signedIn);
    expect(await as("jan@EXAMPLE.com", "signIn", { password })).toEqual(
      signedIn,
    );
    expect(await as("jaN@example.com", "signUp", { password })).toEqual(
      signedIn,
    );
    await as("JAN@EXAMPLE.COM", "reset");
    expect(
      await as("Jan@example.com", "reset-verification", {
        code: lastCode(),
        newPassword: NEW_PASSWORD,
      }),
    ).toEqual(signedIn);

    const { users, profiles, accounts } = await rows(t);
    expect(users.map(({ email }) => email)).toStrictEqual([EMAIL]);
    expect(profiles).toHaveLength(1);
    expect(
      accounts.map(({ providerAccountId }) => providerAccountId),
    ).toStrictEqual([EMAIL]);
  });

  it.each(["+48666", 5])(
    "ignores a stranger's phone %j in every flow",
    async (phone) => {
      const t = await openRegistration();
      await call(t, "signUp", { password: PASSWORD, phone });
      await call(t, "email-verification", { phone });
      await call(t, "email-verification", {
        code: lastCode(),
        password: PASSWORD,
        phone,
      });
      await call(t, "signIn", { password: PASSWORD, phone });
      await call(t, "reset", { phone });
      await call(t, "reset-verification", {
        code: lastCode(),
        newPassword: NEW_PASSWORD,
        phone,
      });
      const { users, accounts, codes } = await rows(t);
      expect(users).toHaveLength(1);
      expect(accounts).toHaveLength(1);
      expect(JSON.stringify({ users, accounts, codes })).not.toMatch(/phone/i);
    },
  );

  it("rejects an unknown flow", async () => {
    const t = await openRegistration();
    expect(await errorCode(call(t, "magic", { password: PASSWORD }))).toBe(
      "invalid",
    );
  });
});

describe("e-mailed code", () => {
  it("has 8 digits taken without bias from crypto.getRandomValues", async () => {
    const t = await openRegistration();
    const original = crypto.getRandomValues.bind(crypto);
    const draws = [4_200_000_000, 4_199_999_999, 100_000_007];
    vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
      if (!(array instanceof Uint32Array)) return original(array);
      array[0] = draws.shift() ?? 0;
      return array;
    });
    await signUp(t);
    expect(lastCode()).toBe("99999999");
    await signIn(t);
    expect(lastCode()).toBe("00000007");
    expect(draws).toStrictEqual([]);
  });

  it("works once", async () => {
    const t = await openRegistration();
    await signUp(t);
    const code = lastCode();
    expect(await verify(t, code)).toEqual(signedIn);
    expect((await rows(t)).codes).toStrictEqual([]);
    await expect(verify(t, code)).rejects.toThrow("Email is already verified");
    expect((await rows(t)).sessions).toHaveLength(1);
  });

  it("stops working when a newer one is sent", async () => {
    const t = await openRegistration();
    await signUp(t);
    const first = lastCode();
    await signIn(t);
    await expect(verify(t, first)).rejects.toThrow("Could not verify code");
    expect(await verify(t, lastCode())).toEqual(signedIn);
  });

  it("works for 15 minutes", async () => {
    // convex-test moves its clock forward with every transaction, hence the second of margin.
    const second = 1000;
    const t = await openRegistration();
    let sentAt = Date.now();
    await signUp(t);
    vi.setSystemTime(sentAt + 15 * MINUTE + second);
    await expect(verify(t, lastCode())).rejects.toThrow(
      "Could not verify code",
    );

    sentAt = Date.now();
    await signIn(t);
    vi.setSystemTime(sentAt + 15 * MINUTE - second);
    expect(await verify(t, lastCode())).toEqual(signedIn);
  });

  it("is still accepted after 9 wrong attempts", async () => {
    const t = await openRegistration();
    await signUp(t);
    const code = lastCode();
    await repeat(9, () => verify(t, wrongCode(code)));
    expect(await verify(t, code)).toEqual(signedIn);
  });

  it("is refused after 10 wrong attempts, a freshly sent one included", async () => {
    const t = await openRegistration();
    await signUp(t);
    const code = lastCode();
    await repeat(10, () => verify(t, wrongCode(code)));
    await expect(verify(t, code)).rejects.toThrow("Could not verify code");

    await signIn(t);
    await expect(verify(t, lastCode())).rejects.toThrow(
      "Could not verify code",
    );
    expect((await rows(t)).sessions).toStrictEqual([]);

    vi.setSystemTime(Date.now() + 6 * MINUTE + 1);
    expect(await verify(t, lastCode())).toEqual(signedIn);
  });
});

describe("password attempts", () => {
  it("sets the hourly limit explicitly", () => {
    expect(authConfig?.signIn).toStrictEqual({ maxFailedAttempsPerHour: 10 });
  });

  it.each([
    ["signIn", signIn],
    ["signUp", signUp],
  ])("counts one attempt per wrong password via %s", async (_flow, attempt) => {
    const t = await withVerifiedUser();
    await repeat(9, () => attempt(t, WRONG_PASSWORD));
    expect(await attempt(t, PASSWORD)).toEqual(signedIn);
  });

  it.each([
    ["signIn", signIn],
    ["signUp", signUp],
  ])(
    "refuses the right password after 10 wrong ones via %s",
    async (_flow, attempt) => {
      const t = await withVerifiedUser();
      await repeat(10, () => attempt(t, WRONG_PASSWORD));
      await expect(signIn(t)).rejects.toThrow("TooManyFailedAttempts");
      await expect(signUp(t)).rejects.toThrow("TooManyFailedAttempts");
    },
  );
});

describe("address registered by a stranger", () => {
  it.each([
    ["a wrong", { password: WRONG_PASSWORD }],
    ["a missing", {}],
  ])(
    "is not confirmed with %s password, and the code stays valid",
    async (_name, params) => {
      const t = await openRegistration();
      await signUp(t);
      const code = lastCode();
      await expect(
        call(t, "email-verification", { code, ...params }),
      ).rejects.toThrow();
      await expectUnconfirmed(t);
      expect(await verify(t, code)).toEqual(signedIn);
    },
  );

  it("is not confirmed by a code sent through the reset flow", async () => {
    const t = await openRegistration();
    await signUp(t);
    expect(await call(t, "reset", { code: lastCode() })).toEqual(notSignedIn);
    await expectUnconfirmed(t);
  });

  it("limits password guesses made together with a code", async () => {
    const t = await openRegistration();
    await signUp(t);
    const code = lastCode();
    await repeat(10, () => verify(t, code, WRONG_PASSWORD));
    await expect(verify(t, code)).rejects.toThrow("TooManyFailedAttempts");
    await expectUnconfirmed(t);
  });

  it("goes to its owner through a reset, which ends the stranger's password", async () => {
    const t = await openRegistration();
    const strangerPassword = PASSWORD;
    await signUp(t, strangerPassword);
    await expect(signUp(t, NEW_PASSWORD)).rejects.toThrow("InvalidSecret");
    await expect(verify(t, lastCode(), NEW_PASSWORD)).rejects.toThrow(
      "InvalidSecret",
    );

    await call(t, "reset");
    expect(await resetPassword(t, lastCode(), NEW_PASSWORD)).toEqual(signedIn);

    await expect(signIn(t, strangerPassword)).rejects.toThrow("InvalidSecret");
    await expect(signUp(t, strangerPassword)).rejects.toThrow("InvalidSecret");
    expect(await signIn(t, NEW_PASSWORD)).toEqual(signedIn);
    const { users, profiles } = await rows(t);
    expect(users).toHaveLength(1);
    expect(profiles).toHaveLength(1);
  });
});

describe("password reset", () => {
  it.each([
    ["unconfirmed", openRegistration],
    ["confirmed", withVerifiedUser],
  ])(
    "requires a code and writes nothing without one (%s account)",
    async (_name, prepare) => {
      const t = await prepare();
      await signUp(t);
      const before = await rows(t);
      const mails = sentCodes.length;
      expect(
        await errorCode(
          call(t, "reset-verification", { newPassword: NEW_PASSWORD }),
        ),
      ).toBe("invalid");
      expect(await rows(t)).toStrictEqual(before);
      expect(sentCodes).toHaveLength(mails);
    },
  );

  it("changes the password only with a valid code and ends other sessions", async () => {
    const t = await withVerifiedUser();
    const [oldSession] = (await rows(t)).sessions;
    await call(t, "reset");
    const code = lastCode();

    await expect(resetPassword(t, wrongCode(code))).rejects.toThrow(
      "Could not verify code",
    );
    await expect(signIn(t, NEW_PASSWORD)).rejects.toThrow("InvalidSecret");

    expect(await resetPassword(t, code)).toEqual(signedIn);
    const { sessions } = await rows(t);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?._id).not.toBe(oldSession?._id);

    await expect(signIn(t)).rejects.toThrow("InvalidSecret");
    expect(await signIn(t, NEW_PASSWORD)).toEqual(signedIn);
    await expect(resetPassword(t, code)).rejects.toThrow(
      "Could not verify code",
    );
  });

  it("rejects a short new password without using up the code", async () => {
    const t = await withVerifiedUser();
    await call(t, "reset");
    expect(await errorCode(resetPassword(t, lastCode(), "a".repeat(9)))).toBe(
      "invalid",
    );
    expect(await resetPassword(t, lastCode())).toEqual(signedIn);
  });
});

describe("code e-mail limit", () => {
  const reset = (t: T, email = EMAIL) => call(t, "reset", { email });
  const resend = (t: T, email = EMAIL) =>
    call(t, "email-verification", { email });

  function advance(ms: number) {
    vi.setSystemTime(Date.now() + ms);
  }

  // Creating the account sends a code, so the clock moves until the limit is full again.
  async function withFullLimit(prepare: () => Promise<T>) {
    const t = await prepare();
    advance(3 * HOUR);
    sentCodes.length = 0;
    return t;
  }

  async function unconfirmed() {
    const t = await openRegistration();
    await signUp(t);
    return t;
  }

  const confirmedWithFullLimit = () => withFullLimit(withVerifiedUser);
  const unconfirmedWithFullLimit = () => withFullLimit(unconfirmed);

  async function expectLimited(attempt: Promise<unknown>) {
    expect(await errorCode(attempt)).toBe("rate_limited");
  }

  async function exhaust(attempt: () => Promise<unknown>) {
    for (let i = 0; i < 3; i++) await attempt();
    await expectLimited(attempt());
  }

  it("sends exactly 3 e-mails for 50 reset requests in a row", async () => {
    const t = await confirmedWithFullLimit();
    for (let i = 0; i < 3; i++) await reset(t);
    for (let i = 3; i < 50; i++) await expectLimited(reset(t));
    expect(sentCodes).toHaveLength(3);
  });

  it("allows one more, and only one, after an hour", async () => {
    const t = await confirmedWithFullLimit();
    await exhaust(() => reset(t));

    advance(59 * MINUTE);
    await expectLimited(reset(t));
    // convex-test moves its clock forward with every transaction, hence the second of margin.
    advance(MINUTE + 1000);
    await reset(t);
    await expectLimited(reset(t));
    expect(sentCodes).toHaveLength(4);
  });

  it.each([
    ["reset", (t: T) => reset(t, "JAN@example.com")],
    ["email-verification", (t: T) => resend(t, " jan@EXAMPLE.com ")],
    [
      "signIn",
      (t: T) =>
        call(t, "signIn", { email: "Jan@Example.com", password: PASSWORD }),
    ],
    [
      "signUp",
      (t: T) =>
        call(t, "signUp", { email: " JAN@EXAMPLE.COM", password: PASSWORD }),
    ],
  ])(
    "is shared by all flows and spellings: %s is refused after a mix",
    async (_flow, attempt) => {
      const t = await unconfirmedWithFullLimit();
      await signUp(t);
      await signIn(t);
      await resend(t, "Jan@example.com ");
      await expectLimited(attempt(t));
      expect(sentCodes).toHaveLength(3);
    },
  );

  it.each([
    ["reset", confirmedWithFullLimit, reset, resetPassword],
    ["verification", unconfirmedWithFullLimit, resend, verify],
  ])(
    "keeps the last %s code usable once the limit is reached",
    async (_name, prepare, request, redeem) => {
      const t = await prepare();
      await exhaust(() => request(t));
      const before = (await rows(t)).codes;

      await expectLimited(request(t));
      expect((await rows(t)).codes).toStrictEqual(before);
      expect(await redeem(t, lastCode())).toEqual(signedIn);
    },
  );

  it("does not affect other addresses", async () => {
    const t = await confirmedWithFullLimit();
    await exhaust(() => reset(t));

    await call(t, "signUp", { email: OTHER_EMAIL, password: PASSWORD });
    await reset(t, OTHER_EMAIL);
    expect(sentCodes).toHaveLength(5);
  });

  it("holds for parallel requests", async () => {
    const t = await confirmedWithFullLimit();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => reset(t)),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(
      3,
    );
    expect(sentCodes).toHaveLength(3);
  });

  it.each([
    ["reset", {}],
    ["email-verification", {}],
    ["signIn", { password: PASSWORD }],
  ])(
    "counts and sends nothing for %s on an address without an account",
    async (flow, params) => {
      const t = await openRegistration();
      for (let i = 0; i < 4; i++) {
        await expect(call(t, flow, params)).rejects.toThrow("InvalidAccountId");
      }
      expect(sentCodes).toStrictEqual([]);
      expect((await rows(t)).accounts).toStrictEqual([]);

      await exhaust(() => signUp(t));
      expect(sentCodes).toHaveLength(3);
    },
  );

  it("counts nothing for a sign-up refused because registration is off", async () => {
    const t = setup();
    for (let i = 0; i < 4; i++) {
      expect(await errorCode(signUp(t))).toBe("switch_off");
    }
    await setRegistration(t, true);
    await exhaust(() => signUp(t));
    expect(sentCodes).toHaveLength(3);
  });

  it("is not used by sign-ins to a confirmed account, which work without it", async () => {
    const t = await confirmedWithFullLimit();
    for (let i = 0; i < 5; i++) {
      expect(await signIn(t)).toEqual(signedIn);
      expect(await signUp(t)).toEqual(signedIn);
    }
    await exhaust(() => reset(t));

    expect(await signIn(t)).toEqual(signedIn);
    expect(await signUp(t)).toEqual(signedIn);
    expect(sentCodes).toHaveLength(3);
  });

  it("a resend for a confirmed account sends and counts nothing", async () => {
    const t = await confirmedWithFullLimit();
    for (let i = 0; i < 4; i++) {
      await expect(resend(t)).rejects.toThrow("Email is already verified");
    }
    expect(sentCodes).toStrictEqual([]);

    await exhaust(() => reset(t));
    expect(sentCodes).toHaveLength(3);
  });

  it("still sends a code to an unconfirmed account while registration is off", async () => {
    const t = await unconfirmedWithFullLimit();
    await setRegistration(t, false);
    expect(await signUp(t)).toEqual(notSignedIn);
    expect(sentCodes).toHaveLength(1);
  });

  it("is not used by a wrong password on an unconfirmed account", async () => {
    const t = await unconfirmedWithFullLimit();
    for (let i = 0; i < 4; i++) {
      await expect(signIn(t, WRONG_PASSWORD)).rejects.toThrow("InvalidSecret");
      await expect(signUp(t, WRONG_PASSWORD)).rejects.toThrow("InvalidSecret");
    }
    await exhaust(() => signIn(t));
    expect(sentCodes).toHaveLength(3);
  });

  it("counts an e-mail that could not be sent", async () => {
    const t = await confirmedWithFullLimit();
    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(new Response("{}", { status: 500 })),
    );
    for (let i = 0; i < 3; i++) {
      await expect(reset(t)).rejects.toMatchObject({ code: "unavailable" });
    }
    await expectLimited(reset(t));
  });

  it("tells the client neither the address nor whether it has an account", async () => {
    const t = await confirmedWithFullLimit();
    await exhaust(() => reset(t));
    const error = await rejection(reset(t));
    expect((error as ConvexError<Record<string, string>>).data).toStrictEqual({
      code: "rate_limited",
      message: "Too many code e-mails, try again later",
    });
    expect(error.message).not.toContain(EMAIL);
  });
});

describe("api.accounts.mutations.setRole", () => {
  it("lets an admin change a role and logs them as the author", async () => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    const { userId } = await createUser(t, { role: "user" });
    await t.run((ctx) => ctx.db.patch(userId, { emailVerificationTime: 1 }));
    await admin.asUser.mutation(api.accounts.mutations.setRole, {
      userId,
      role: "moderator",
    });
    const { profiles, roleLog } = await rows(t);
    expect(profiles.map(({ role }) => role)).toStrictEqual([
      "admin",
      "moderator",
    ]);
    expect(roleLog).toHaveLength(1);
    expect(roleLog[0]).toMatchObject({
      userId,
      from: "user",
      to: "moderator",
      by: admin.userId,
    });
  });

  it("does not promote an account with an unconfirmed e-mail", async () => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    const { userId } = await createUser(t, { role: "user" });
    expect(
      await errorCode(
        admin.asUser.mutation(api.accounts.mutations.setRole, {
          userId,
          role: "admin",
        }),
      ),
    ).toBe("conflict");
    expect((await rows(t)).roleLog).toStrictEqual([]);
  });

  it.each<Role>(["user", "moderator"])(
    "forbids a %s to promote themselves",
    async (role) => {
      const t = setup();
      const { asUser, userId } = await createUser(t, { role });
      expect(
        await errorCode(
          asUser.mutation(api.accounts.mutations.setRole, {
            userId,
            role: "admin",
          }),
        ),
      ).toBe("forbidden");
      const { profiles, roleLog } = await rows(t);
      expect(profiles.map((profile) => profile.role)).toStrictEqual([role]);
      expect(roleLog).toStrictEqual([]);
    },
  );

  it("refuses an anonymous caller", async () => {
    const t = setup();
    const { userId } = await createUser(t, { role: "user" });
    expect(
      await errorCode(
        t.mutation(api.accounts.mutations.setRole, { userId, role: "admin" }),
      ),
    ).toBe("unauthenticated");
  });

  it("does not let the last admin demote themselves", async () => {
    const t = setup();
    const { asUser, userId } = await createUser(t, { role: "admin" });
    expect(
      await errorCode(
        asUser.mutation(api.accounts.mutations.setRole, {
          userId,
          role: "user",
        }),
      ),
    ).toBe("conflict");
    const { profiles, roleLog } = await rows(t);
    expect(profiles[0]?.role).toBe("admin");
    expect(roleLog).toStrictEqual([]);
  });
});

describe("api.accounts.mutations.endSessions", () => {
  const end = (asUser: Pick<T, "mutation">, userId: string) =>
    asUser.mutation(api.accounts.mutations.endSessions, { userId });

  async function addSessions(t: T, userId: Id<"users">, count: number) {
    await t.run(async (ctx) => {
      for (let i = 0; i < count; i++) {
        await ctx.db.insert("authSessions", {
          userId,
          expirationTime: Date.now() + HOUR,
        });
      }
    });
  }

  async function sessionOwners(t: T) {
    return (await rows(t)).sessions.map((session) => session.userId);
  }

  const refresh = (t: T, refreshToken: string) =>
    t.action(api.auth.signIn, { refreshToken });

  async function signedInTokens(t: T) {
    const { tokens } = await signIn(t);
    if (!tokens) throw new Error("not signed in");
    return tokens;
  }

  it("refuses a signed-out visitor", async () => {
    const t = setup();
    const { userId } = await createUser(t, { role: "user" });
    expect(await errorCode(end(t, userId))).toBe("unauthenticated");
    expect(await sessionOwners(t)).toStrictEqual([userId]);
  });

  it.each<Role>(["user", "moderator"])("forbids a %s", async (role) => {
    const t = setup();
    const { asUser, userId } = await createUser(t, { role });
    expect(await errorCode(end(asUser, userId))).toBe("forbidden");
    expect(await sessionOwners(t)).toStrictEqual([userId]);
  });

  it("ends every session of that user and of no one else", async () => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    const target = await createUser(t, { role: "user" });
    const other = await createUser(t, { role: "user" });
    await addSessions(t, target.userId, 1);

    expect(await end(admin.asUser, target.userId)).toStrictEqual({ ended: 2 });

    expect(await sessionOwners(t)).toStrictEqual([admin.userId, other.userId]);
    expect(await end(admin.asUser, target.userId)).toStrictEqual({ ended: 0 });
  });

  it("lets an admin end their own sessions", async () => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    expect(await end(admin.asUser, admin.userId)).toStrictEqual({ ended: 1 });
    expect(await sessionOwners(t)).toStrictEqual([]);
  });

  it.each([
    [999, 999, 0],
    [1000, 1000, 0],
    [1001, 1000, 1],
  ])("ends %s sessions as %s, leaving %s", async (count, ended, left) => {
    const t = setup();
    const admin = await createUser(t, { role: "admin" });
    const userId = await t.run((ctx) => ctx.db.insert("users", {}));
    await addSessions(t, userId, count);

    expect(await end(admin.asUser, userId)).toStrictEqual({ ended });

    expect(await sessionOwners(t)).toHaveLength(left + 1);
  });

  it.each(["mistyped", "of another table", "of a deleted user"])(
    "answers not_found for an id %s",
    async (kind) => {
      const t = setup();
      const admin = await createUser(t, { role: "admin" });
      const id = await t.run(async (ctx) => {
        if (kind === "mistyped") return "nonsense";
        const userId = await ctx.db.insert("users", {});
        if (kind === "of another table") {
          return ctx.db.insert("profiles", { userId, role: "user" });
        }
        await ctx.db.delete(userId);
        return userId;
      });
      expect(await errorCode(end(admin.asUser, id))).toBe("not_found");
      expect(await sessionOwners(t)).toStrictEqual([admin.userId]);
    },
  );

  it("stops the refresh of an ended session, and of no other", async () => {
    const t = await withVerifiedUser();
    const ended = await signedInTokens(t);
    const userId = (await rows(t)).users[0]?._id;
    if (!userId) throw new Error("no user");
    const admin = await createUser(t, { role: "admin" });
    const other = await createUser(t, { role: "user" });
    const otherTokens = await t.run(async (ctx) => {
      const [session] = await ctx.db
        .query("authSessions")
        .withIndex("userId", (q) => q.eq("userId", other.userId))
        .collect();
      if (!session) throw new Error("no session");
      const tokenId = await ctx.db.insert("authRefreshTokens", {
        sessionId: session._id,
        expirationTime: Date.now() + HOUR,
      });
      return `${tokenId}|${session._id}`;
    });

    await end(admin.asUser, userId);

    expect(await refresh(t, ended.refreshToken)).toEqual(notSignedIn);
    expect(await refresh(t, otherTokens)).toEqual(signedIn);
    expect(await signIn(t)).toEqual(signedIn);
  });
});

describe("internal.accounts.cli.grantRole", () => {
  const grant = (t: T, role: Role, email = EMAIL) =>
    t.mutation(internal.accounts.cli.grantRole, { email, role });

  it("makes a signed-up user the first admin, logged without an author", async () => {
    const t = await withVerifiedUser();
    await grant(t, "admin");
    const { profiles, roleLog } = await rows(t);
    expect(profiles[0]?.role).toBe("admin");
    expect(roleLog).toHaveLength(1);
    expect(roleLog[0]).toMatchObject({ from: "user", to: "admin" });
    expect(roleLog[0]).not.toHaveProperty("by");
  });

  it("does not demote the last admin", async () => {
    const t = await withVerifiedUser();
    await grant(t, "admin");
    expect(await errorCode(grant(t, "user"))).toBe("conflict");
    expect((await rows(t)).profiles[0]?.role).toBe("admin");
  });

  it("throws not_found for an unknown e-mail", async () => {
    const t = await withVerifiedUser();
    expect(await errorCode(grant(t, "admin", "ola@example.com"))).toBe(
      "not_found",
    );
  });

  it("accepts any spelling of the address and rejects a malformed one", async () => {
    const t = await withVerifiedUser();
    await grant(t, "moderator", " JAN@Example.com ");
    expect((await rows(t)).profiles[0]?.role).toBe("moderator");
    expect(await errorCode(grant(t, "admin", "jan"))).toBe("invalid");
  });

  it("throws conflict while the e-mail is unconfirmed", async () => {
    const t = await openRegistration();
    await signUp(t);
    expect(await errorCode(grant(t, "admin"))).toBe("conflict");
    expect((await rows(t)).profiles[0]?.role).toBe("user");
  });
});

describe("wiring", () => {
  it("keeps the library's own password hashing outside tests", () => {
    expect(passwordConfig).toMatchObject({ id: "password" });
    expect(passwordConfig).not.toHaveProperty("crypto");
  });

  it("exports every auth function on the wrapper allowlist, store internal", () => {
    for (const name of ["signIn", "signOut", "isAuthenticated"] as const) {
      expect(Reflect.get(authModule[name], "isPublic"), name).toBe(true);
    }
    expect(Reflect.get(authModule.store, "isInternal")).toBe(true);
    expect(Reflect.has(authModule.store, "isPublic")).toBe(false);
  });

  it("serves the public keys, and no sign-in routes, over HTTP", async () => {
    vi.stubEnv("JWKS", '{"keys":[]}');
    const t = setup();
    const jwks = await t.fetch("/.well-known/jwks.json");
    expect(await jwks.json()).toStrictEqual({ keys: [] });
    const discovery = await t.fetch("/.well-known/openid-configuration");
    expect(await discovery.json()).toMatchObject({
      issuer: "http://localhost:3211",
    });
    expect((await t.fetch("/api/auth/signin/password")).status).toBe(404);
  });
});
