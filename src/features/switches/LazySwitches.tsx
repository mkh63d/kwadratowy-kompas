import { lazy, Suspense } from "react";

// Readers must not download the panel.
const Switches = lazy(() => import("./Switches"));

export function LazySwitches() {
  return (
    <Suspense fallback={<p role="status">Wczytuję…</p>}>
      <Switches />
    </Suspense>
  );
}
