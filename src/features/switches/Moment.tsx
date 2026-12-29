import { formatDateTime } from "../../lib/dates";

export function Moment({ at }: { at: number }) {
  return (
    <time dateTime={new Date(at).toISOString()}>{formatDateTime(at)}</time>
  );
}
