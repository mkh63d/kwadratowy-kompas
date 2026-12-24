const PREFIX = "kki";
const SECRET_BYTES = 32;
const TOKEN_PATTERN = /^kki\.([a-z0-9-]+)\.([A-Za-z0-9_-]{43})$/;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

// Call from actions only: queries and mutations get seeded, predictable randomness.
export function generateIngestToken(sourceKey: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SECRET_BYTES));
  return `${PREFIX}.${sourceKey}.${base64Url(bytes)}`;
}

export function parseIngestToken(token: string): { sourceKey: string } | null {
  const sourceKey = TOKEN_PATTERN.exec(token)?.[1];
  return sourceKey === undefined ? null : { sourceKey };
}

export async function hashIngestToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}
