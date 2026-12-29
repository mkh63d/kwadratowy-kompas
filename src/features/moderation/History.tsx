import type { ModerationAction } from "../../../convex/lib/enums";
import { formatDateTime } from "../../lib/dates";
import { ACTION_LABELS, REASON_LABELS } from "./labels";

export function History({
  rows,
}: {
  rows: {
    action: ModerationAction;
    at: number;
    byEmail?: string;
    reason?: string;
  }[];
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-slate-600">Nie ma jeszcze historii.</p>;
  }
  return (
    <ul className="space-y-2 text-sm wrap-break-word">
      {rows.map((row, index) => (
        <li key={`${row.at} ${index}`}>
          {ACTION_LABELS[row.action]}
          {row.reason &&
            Object.hasOwn(REASON_LABELS, row.reason) &&
            ` (${REASON_LABELS[row.reason as keyof typeof REASON_LABELS]})`}
          {" · "}
          <time dateTime={new Date(row.at).toISOString()}>
            {formatDateTime(row.at)}
          </time>
          {row.byEmail && ` · ${row.byEmail}`}
        </li>
      ))}
    </ul>
  );
}
