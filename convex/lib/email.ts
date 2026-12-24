// Convex provides process.env, but convex/tsconfig.json loads no Node types.
declare const process: { env: Record<string, string | undefined> };

const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

type Email = { to: string; subject: string; text: string };

class EmailError extends Error {
  constructor(
    readonly code: "config" | "unavailable",
    message: string,
  ) {
    super(message);
    this.name = "EmailError";
  }
}

export async function sendEmail(email: Email): Promise<void> {
  const provider = process.env.EMAIL_PROVIDER || "log";
  if (provider === "log") {
    requireLocalSite();
    return logEmail(email);
  }
  if (provider === "resend") return sendWithResend(email);
  throw new EmailError("config", "EMAIL_PROVIDER must be log or resend");
}

// `log` prints login codes, so it must never run on a deployment that real users reach.
function requireLocalSite() {
  const site = process.env.SITE_URL ?? "";
  if (!URL.canParse(site) || !LOCAL_HOSTS.has(new URL(site).hostname)) {
    throw new EmailError(
      "config",
      "EMAIL_PROVIDER=log works only when SITE_URL is a localhost address; set EMAIL_PROVIDER=resend",
    );
  }
}

// The text stays readable because local sign-up needs the code from the log.
function logEmail({ to, subject, text }: Email) {
  const maskedTo = to.replace(/^(.?).*?(@[^@]*)?$/s, "$1***$2");
  console.log(`[email:log] to=${maskedTo} subject=${subject}\n${text}`);
}

function requiredEnv(name: "EMAIL_API_KEY" | "EMAIL_FROM") {
  const value = process.env[name];
  if (!value) throw new EmailError("config", `${name} is required for resend`);
  return value;
}

async function sendWithResend({ to, subject, text }: Email) {
  const apiKey = requiredEnv("EMAIL_API_KEY");
  const from = requiredEnv("EMAIL_FROM");
  let response: Response;
  try {
    response = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // No cause: a fetch error for a malformed header can quote the key.
    throw new EmailError("unavailable", "Resend is unreachable");
  }
  // The response body is left out: it can echo the recipient or the key.
  if (!response.ok) {
    throw new EmailError(
      "unavailable",
      `Resend rejected the e-mail (HTTP ${response.status})`,
    );
  }
}
