import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { Card } from "../../components/ui/Card";
import { History } from "./History";
import { ItemDate } from "./ItemDate";
import { SourceUrl } from "./SourceUrl";

export type RawItemDetails = NonNullable<
  FunctionReturnType<typeof api.moderation.queries.getRawItem>
>;

// Everything here comes from outside: it is rendered as text, never as markup.
export function RawItem({
  item,
  textHidden = false,
}: {
  item: RawItemDetails;
  /** While another copy of the text is shown, so that a screen reader meets one. */
  textHidden?: boolean;
}) {
  return (
    <>
      <Card className="space-y-2">
        <h2 className="text-base font-semibold">Treść źródłowa</h2>
        <p className="text-muted text-sm wrap-break-word">
          {item.sourceName}
          <ItemDate item={item} />
        </p>
        {item.erased ? (
          <p className="text-sm">Treść tej pozycji została usunięta.</p>
        ) : (
          <p
            aria-hidden={textHidden || undefined}
            className="text-sm wrap-anywhere whitespace-pre-wrap"
          >
            {item.text}
          </p>
        )}
        {item.url && <SourceUrl url={item.url} />}
      </Card>
      <section aria-label="Historia pozycji" className="space-y-2">
        <h2 className="text-base font-semibold">Historia</h2>
        <History rows={item.history} />
      </section>
    </>
  );
}
