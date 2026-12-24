import { ConvexHttpClient } from "convex/browser";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing configuration: set ${name} in the Vercel env.`);
  }
  return value;
}

// A new client per call: it holds auth state, and warm instances share modules.
export function getConvexClient(): ConvexHttpClient {
  return new ConvexHttpClient(requireEnv("CONVEX_URL"));
}

export function siteUrl(): string {
  return requireEnv("SITE_URL");
}
