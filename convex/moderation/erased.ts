import type { Doc } from "../_generated/dataModel";

// What `ingest/cli.ts` leaves as the content hash of an erased item; no real hash can equal it.
const ERASED_HASH = "erased";

export function isErased(item: Pick<Doc<"rawItems">, "contentHash">): boolean {
  return item.contentHash === ERASED_HASH;
}
