import { lazy, Suspense } from "react";

// Readers must not download the panel, its form or the Zod rules.
const NewEntry = lazy(() => import("./NewEntry"));

export function LazyNewEntry() {
  return (
    <Suspense fallback={<p role="status">Wczytuję…</p>}>
      <NewEntry />
    </Suspense>
  );
}
