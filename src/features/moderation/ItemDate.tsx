import { formatDateTime } from "../../lib/dates";

// Ingest accepts numbers that are no date, and `toISOString` throws on them.
const isDate = (at: number) => !Number.isNaN(new Date(at).getTime());

export function ItemDate({
  item: { postedAt, receivedAt },
}: {
  item: { postedAt?: number; receivedAt: number };
}) {
  const posted = postedAt !== undefined && isDate(postedAt);
  const at = posted ? postedAt : receivedAt;
  if (!isDate(at)) return null;
  return (
    <>
      {" · "}
      {posted ? "wysłano" : "otrzymano"}{" "}
      <time dateTime={new Date(at).toISOString()}>{formatDateTime(at)}</time>
    </>
  );
}
