const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

// Not a CSPRNG: for slugs and message nonces, never for secrets.
export function randomAlphanumeric(length: number): string {
  let result = "";
  for (let i = 0; i < length; i++) {
    result += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return result;
}
