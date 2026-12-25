import type { AuthConfig } from "convex/server";

// Convex provides process.env, but convex/tsconfig.json loads no Node types.
declare const process: { env: { CONVEX_SITE_URL: string } };

export default {
  providers: [{ domain: process.env.CONVEX_SITE_URL, applicationID: "convex" }],
} satisfies AuthConfig;
