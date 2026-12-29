import { usePaginatedQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { Field } from "../../components/ui/Field";
import { Select } from "../../components/ui/Select";
import { PAGE_SIZE, PagedList } from "../moderation/PagedList";
import {
  BACKLOG_HISTORY,
  describeSwitch,
  loggedCount,
  type HistoryRow,
  type Source,
  type SwitchState,
} from "./model";
import { Moment } from "./Moment";

// The reason is typed by a person: text only, never markup.
function Change({ row, name }: { row: HistoryRow; name: string }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">
        {name}: {row.to ? "włączono" : "wyłączono"}
      </p>
      <p className="text-slate-600">
        <Moment at={row.at} />
        {row.byEmail && `, ${row.byEmail}`}
      </p>
      {row.reason && <p>Powód: {row.reason}</p>}
      {row.backlog && (
        <p>
          Czekające ({loggedCount(row.key, row.backlogCount ?? 0)}):{" "}
          {BACKLOG_HISTORY[row.backlog]}
        </p>
      )}
    </div>
  );
}

function Changes({ filter, sources }: { filter: string; sources: Source[] }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.switches.queries.history,
    filter ? { key: filter } : {},
    { initialNumItems: PAGE_SIZE },
  );
  return (
    <PagedList
      paged={{
        results: results.map((row) => ({
          ...row,
          _id: `${row.at} ${row.key} ${row.to}`,
        })),
        status,
        loadMore,
      }}
      empty={<p>Nie ma jeszcze historii.</p>}
    >
      {(row) => (
        <Change row={row} name={describeSwitch(row.key, sources).fullName} />
      )}
    </PagedList>
  );
}

export function SwitchHistory({
  switches,
  sources,
}: {
  switches: SwitchState[];
  sources: Source[];
}) {
  const [filter, setFilter] = useState("");
  return (
    <section aria-labelledby="switch-history" className="space-y-4">
      <h2 id="switch-history" className="text-xl font-semibold">
        Historia
      </h2>
      <Field label="Pokaż zmiany">
        <Select
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="">Wszystkie przełączniki</option>
          {switches.map(({ key }) => (
            <option key={key} value={key}>
              {describeSwitch(key, sources).fullName}
            </option>
          ))}
        </Select>
      </Field>
      <Changes key={filter} filter={filter} sources={sources} />
    </section>
  );
}
