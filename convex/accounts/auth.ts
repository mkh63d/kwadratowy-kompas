import {
  ConvexCredentials,
  type ConvexCredentialsUserConfig,
} from "@convex-dev/auth/providers/ConvexCredentials";
import { Email } from "@convex-dev/auth/providers/Email";
import { Password } from "@convex-dev/auth/providers/Password";
import { retrieveAccount } from "@convex-dev/auth/server";
import { z } from "zod";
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

function validatePasswordRequirements(password: unknown) {
  if (
    typeof password !== "string" ||
    [...password].length < MIN_PASSWORD_LENGTH
  ) {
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

type Authorize = typeof options.authorize;

const credentialsSchema = z.looseObject({
  email: z.string(),
  password: z.string().optional(),
  newPassword: z.string().optional(),
  code: z.string().optional(),
});

// The library's signUp flow checks the password of an existing account without the
// failed-attempt limit, so the limited check has to run first.
async function limitSignUpGuesses(
  ctx: Parameters<Authorize>[1],
  { email, password }: z.infer<typeof credentialsSchema>,
) {
  try {
    await retrieveAccount(ctx, {
      provider: PROVIDER_ID,
      account: { id: email, secret: password },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "InvalidAccountId") return;
    throw error;
  }
}

export const passwordProvider = ConvexCredentials<DataModel>({
  ...options,
  authorize: async (params, ctx) => {
    // Convex validation errors quote the arguments, so a malformed call must not get that far.
    const credentials = credentialsSchema.safeParse(params);
    if (!credentials.success) appError("invalid", "Malformed credentials");
    if (params.flow === "signUp") {
      await limitSignUpGuesses(ctx, credentials.data);
    }
    return options.authorize(params, ctx);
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
