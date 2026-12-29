import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { Card } from "../../components/ui/Card";
import { formatDateTime } from "../../lib/dates";
import { isAllowedUrl } from "./entryFormModel";
import { History } from "./History";

export type RawItemDetails = NonNullable<
  FunctionReturnType<typeof api.moderation.queries.getRawItem>
>;

// Everything here comes from outside: it is rendered as text, never as markup.
export function RawItem({ item }: { item: RawItemDetails }) {
  const at = item.postedAt ?? item.receivedAt;
  return (
    <>
      <Card className="space-y-2">
        <h2 className="text-base font-semibold">Treść źródłowa</h2>
        <p className="text-sm wrap-break-word text-slate-600">
          {item.sourceName} · {item.postedAt ? "wysłano" : "otrzymano"}{" "}
          <time dateTime={new Date(at).toISOString()}>
            {formatDateTime(at)}
          </time>
        </p>
        {item.erased ? (
          <p className="text-sm">Treść tej pozycji została usunięta.</p>
        ) : (
          <p className="text-sm wrap-anywhere whitespace-pre-wrap">
            {item.text}
          </p>
        )}
        {item.url && (
          <p className="text-sm wrap-anywhere">
            {isAllowedUrl(item.url) ? (
              // A new tab, so that the typed text is not lost.
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="rounded text-indigo-600 underline focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                {item.url}
              </a>
            ) : (
              item.url
            )}
          </p>
        )}
      </Card>
      <section aria-label="Historia pozycji" className="space-y-2">
        <h2 className="text-base font-semibold">Historia</h2>
        <History rows={item.history} />
      </section>
    </>
  );
}
