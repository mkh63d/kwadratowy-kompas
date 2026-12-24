import { convexAuth } from "@convex-dev/auth/server";
import { afterUserCreatedOrUpdated, passwordProvider } from "./accounts/auth";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [passwordProvider],
  signIn: { maxFailedAttempsPerHour: 10 },
  callbacks: { afterUserCreatedOrUpdated },
});
