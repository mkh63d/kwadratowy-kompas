import {
  ConvexCredentials,
  type ConvexCredentialsUserConfig,
} from "@convex-dev/auth/providers/ConvexCredentials";
import { Email } from "@convex-dev/auth/providers/Email";
import { Password } from "@convex-dev/auth/providers/Password";
import { retrieveAccount } from "@convex-dev/auth/server";
import { z } from "zod";
import { internal } from "../_generated/api";
import type { DataModel, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { sendEmail } from "../lib/email";
import { appError } from "../lib/errors";
import { assertEnabled } from "../lib/switches";

const PROVIDER_ID = "password";
const MIN_PASSWORD_LENGTH = 10;
const CODE_LENGTH = 8;
const CODE_TTL_MINUTES = 15;

const CODE_RANGE = 10 ** CODE_LENGTH;
const UNBIASED_LIMIT = Math.floor(2 ** 32 / CODE_RANGE) * CODE_RANGE;

function generateCode(): string {
  const random = new Uint32Array(1);
  let value: number;
  do {
    [value = UNBIASED_LIMIT] = crypto.getRandomValues(random);
  } while (value >= UNBIASED_LIMIT);
  return String(value % CODE_RANGE).padStart(CODE_LENGTH, "0");
}

const EmailCode = Email({
  maxAge: CODE_TTL_MINUTES * 60,
  generateVerificationToken: () => Promise.resolve(generateCode()),
  sendVerificationRequest: ({ identifier, token }) =>
    sendEmail({
      to: identifier,
      subject: "Twój kod do Kwadratowego Kompasu",
      text: `Twój kod: ${token}\n\nKod jest ważny ${CODE_TTL_MINUTES} minut. Jeśli to nie Ty o niego prosisz, zignoruj tę wiadomość.`,
    }),
});

function validatePasswordRequirements(password: string) {
  if ([...password].length < MIN_PASSWORD_LENGTH) {
    appError(
      "invalid",
      `Password must have at least ${MIN_PASSWORD_LENGTH} characters`,
    );
  }
}

const passwordConfig = Password<DataModel>({
  id: PROVIDER_ID,
  verify: EmailCode,
  reset: EmailCode,
  validatePasswordRequirements,
});

// The library keeps the real config, `authorize` included, in an untyped `options` field.
const { options } = passwordConfig as unknown as {
  options: ConvexCredentialsUserConfig<DataModel>;
};

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

// Each flow gets only the keys it needs, so the library never acts on one that was not checked here.
const credentialsSchema = z.discriminatedUnion("flow", [
  z.object({
    flow: z.enum(["signUp", "signIn"]),
    email: emailSchema,
    password: z.string(),
  }),
  z.object({ flow: z.literal("reset"), email: emailSchema }),
  z.object({
    flow: z.literal("reset-verification"),
    email: emailSchema,
    code: z.string(),
    newPassword: z.string(),
  }),
  z.object({
    flow: z.literal("email-verification"),
    email: emailSchema,
    code: z.string().optional(),
    password: z.string().optional(),
  }),
]);

type Credentials = z.infer<typeof credentialsSchema>;
type AuthorizeCtx = Parameters<typeof options.authorize>[1];

// Without a password this only looks the account up. Throws `InvalidAccountId` when there is none.
async function retrievePasswordAccount(
  ctx: AuthorizeCtx,
  email: string,
  password?: string,
) {
  const { account } = await retrieveAccount(ctx, {
    provider: PROVIDER_ID,
    account: { id: email, secret: password },
  });
  return account;
}

// Tells whether `signUp` is for a new, unconfirmed or confirmed account, and so whether it ends
// in an e-mail. The library limits wrong passwords here too.
async function limitSignUpGuesses(
  ctx: AuthorizeCtx,
  email: string,
  password: string,
) {
  try {
    return await retrievePasswordAccount(ctx, email, password);
  } catch (error) {
    if (error instanceof Error && error.message === "InvalidAccountId") {
      return null;
    }
    throw error;
  }
}

async function reserveCodeEmail(
  ctx: AuthorizeCtx,
  email: string,
  newAccount = false,
) {
  await ctx.runMutation(internal.accounts.mutations.reserveCodeEmail, {
    email,
    newAccount,
  });
}

// The library replaces the last code before it sends the next one, so a flow that ends in an
// e-mail has to be counted here, before the library runs.
async function runLimitedChecks(ctx: AuthorizeCtx, credentials: Credentials) {
  const { email } = credentials;
  switch (credentials.flow) {
    case "signUp": {
      const { password } = credentials;
      validatePasswordRequirements(password);
      const account = await limitSignUpGuesses(ctx, email, password);
      if (!account?.emailVerified) {
        await reserveCodeEmail(ctx, email, account === null);
      }
      break;
    }
    case "signIn": {
      const account = await retrievePasswordAccount(ctx, email);
      if (account.emailVerified) break;
      await retrievePasswordAccount(ctx, email, credentials.password);
      await reserveCodeEmail(ctx, email);
      break;
    }
    case "reset":
      await retrievePasswordAccount(ctx, email);
      await reserveCodeEmail(ctx, email);
      break;
    case "email-verification": {
      const { code, password } = credentials;
      if (code === undefined) {
        const account = await retrievePasswordAccount(ctx, email);
        // The library refuses a confirmed account and sends nothing, so it costs nothing.
        if (!account.emailVerified) await reserveCodeEmail(ctx, email);
        break;
      }
      // Without the password, the owner of an address could confirm an account that a stranger
      // registered with it, and the stranger's password would start to work.
      if (password === undefined) appError("invalid", "Password is required");
      await retrievePasswordAccount(ctx, email, password);
      break;
    }
  }
}

export const passwordProvider = ConvexCredentials<DataModel>({
  ...options,
  authorize: async (params, ctx) => {
    // Convex validation errors quote the arguments, so a malformed call must not get that far.
    const credentials = credentialsSchema.safeParse(params);
    if (!credentials.success) appError("invalid", "Malformed credentials");
    await runLimitedChecks(ctx, credentials.data);
    return options.authorize(credentials.data, ctx);
  },
});

// Runs in the transaction that inserts the user, so a throw leaves no user behind.
export async function afterUserCreatedOrUpdated(
  ctx: MutationCtx,
  {
    userId,
    existingUserId,
  }: { userId: Id<"users">; existingUserId: Id<"users"> | null },
): Promise<void> {
  if (existingUserId !== null) return;
  await assertEnabled(ctx, "registration");
  await ctx.db.insert("profiles", { userId, role: "user" });
}
