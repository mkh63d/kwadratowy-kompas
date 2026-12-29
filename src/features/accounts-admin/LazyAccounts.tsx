import { lazy, Suspense } from "react";

// Readers must not download the panel.
const Accounts = lazy(() => import("./Accounts"));

export const LazyAccounts = () => (
  <Suspense fallback={<p role="status">Wczytuję…</p>}>
    <Accounts />
  </Suspense>
);
