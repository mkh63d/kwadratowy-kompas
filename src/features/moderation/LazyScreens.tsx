import { lazy, Suspense, type ComponentType } from "react";

// Readers must not download the panel, its form or the Zod rules.
const NewEntry = lazy(() => import("./NewEntry"));
const Queue = lazy(() => import("./Queue"));
const EntryList = lazy(() => import("./EntryList"));
const EntryPage = lazy(() => import("./EntryPage"));

function Loaded({ Screen }: { Screen: ComponentType }) {
  return (
    <Suspense fallback={<p role="status">Wczytuję…</p>}>
      <Screen />
    </Suspense>
  );
}

export const LazyNewEntry = () => <Loaded Screen={NewEntry} />;
export const LazyQueue = () => <Loaded Screen={Queue} />;
export const LazyEntryList = () => <Loaded Screen={EntryList} />;
export const LazyEntryPage = () => <Loaded Screen={EntryPage} />;
