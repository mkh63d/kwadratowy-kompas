import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { useMemo, type ReactNode } from "react";
import { fallbackTokenStorage } from "./tokenStorage";

function ConvexBoundary({
  url,
  children,
}: {
  url: string;
  children: ReactNode;
}) {
  const client = useMemo(() => new ConvexReactClient(url), [url]);
  const storage = useMemo(() => fallbackTokenStorage(), []);
  return (
    // Sign-in codes are typed into a form. Reading them from the URL would let any
    // `?code=` link sign the visitor out.
    <ConvexAuthProvider
      client={client}
      storage={storage}
      shouldHandleCode={false}
    >
      {children}
    </ConvexAuthProvider>
  );
}

export function Providers({
  convexUrl,
  children,
}: {
  convexUrl: string | undefined;
  children: ReactNode;
}) {
  if (!convexUrl) return <>{children}</>;
  return <ConvexBoundary url={convexUrl}>{children}</ConvexBoundary>;
}
