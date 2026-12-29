import { useQuery } from "convex/react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { mainDate } from "../entries/cardData";
import { TYPE_LABELS } from "../entries/labels";
import { useNow } from "../entries/useNow";
import type { StoredEntry } from "./editEntryModel";
import { FinalAction } from "./FinalAction";
import { ENTRY_STATE_LABELS } from "./labels";
import { HIDDEN_REASONS, lostByMerge } from "./mergeVisibility";
import { NewTabLink } from "./NewTabLink";

const SEARCH_DELAY_MS = 300;
const RESULT_LIMIT = 20;

function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

type Row = Pick<
  StoredEntry,
  | "_id"
  | "title"
  | "status"
  | "type"
  | "startsAt"
  | "endsAt"
  | "deadline"
  | "sourceName"
>;

/** What tells apart entries that share a title. */
function detailsOf(row: Row) {
  return [
    ENTRY_STATE_LABELS[row.status],
    TYPE_LABELS[row.type],
    mainDate(row).text,
    row.sourceName,
  ].join(" · ");
}

function Choice({
  row,
  checked,
  disabled,
  name,
  onChoose,
}: {
  row: Row;
  checked: boolean;
  disabled: boolean;
  name: string;
  onChoose: () => void;
}) {
  return (
    <li>
      {/* The list can change between the clicks of a double click. */}
      <label
        className="flex items-start gap-2 text-sm wrap-anywhere"
        onClick={(event) => {
          if (event.detail > 1) event.preventDefault();
        }}
      >
        <input
          type="radio"
          name={name}
          checked={checked}
          disabled={disabled}
          onChange={onChoose}
          className="mt-0.5 size-4 shrink-0 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        />
        <span className="min-w-0">
          <span className="block font-medium">{row.title}</span>{" "}
          <span className="block text-slate-600">{detailsOf(row)}</span>
        </span>
      </label>
    </li>
  );
}

function searchStatus(
  text: string,
  waiting: boolean,
  found: number | undefined,
) {
  if (!text) return "";
  if (waiting || found === undefined) return "Szukam…";
  return found === 0
    ? "Nic nie znaleźliśmy. Spróbuj krótszego hasła."
    : `Znalezione wpisy: ${found}.`;
}

export function MergeEntry({
  entry,
  busy,
  blockedBy,
  onMerge,
}: {
  entry: StoredEntry;
  busy: boolean;
  blockedBy?: string;
  onMerge: (targetId: Id<"entries">) => void;
}) {
  const [text, setText] = useState("");
  const query = useSettled(text.trim());
  const found = useQuery(
    api.moderation.queries.searchEntries,
    query ? { query, limit: RESULT_LIMIT } : "skip",
  );
  const rows = text.trim()
    ? found?.filter((row) => row._id !== entry._id)
    : undefined;
  const [chosen, setChosen] = useState<Id<"entries"> | null>(null);
  // Followed on its own, so that the choice stays when the search changes.
  const target = useQuery(
    api.moderation.queries.getEntry,
    chosen ? { entryId: chosen } : "skip",
  );
  const sponsoring =
    useQuery(api.switches.queries.publicState, {})?.sponsoring === true;
  const now = useNow();
  const [missing, setMissing] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const name = useId();
  const summaryId = useId();

  const usable =
    chosen &&
    target &&
    target.status !== "rejected" &&
    target.status !== "withdrawn" &&
    !target.mergedInto
      ? target
      : undefined;
  const lost = usable && lostByMerge(entry, usable, sponsoring, now);
  // The chosen one stays on screen when a new search no longer finds it. It goes last, and
  // waits for the results, so that no row moves from under the pointer.
  const searching = !!text.trim() && !rows;
  const kept =
    usable && !searching && !rows?.some((row) => row._id === usable._id)
      ? [usable]
      : [];
  const listed: Row[] = [...(rows ?? []), ...kept];

  return (
    <FinalAction
      title="Scalanie"
      warning="Scalenia nie da się cofnąć. Ten wpis to duplikat: wskaż wpis, który zostaje."
      label="Scal z wybranym wpisem"
      confirmLabel="Tak, scal na zawsze"
      version={[entry.updatedAt, chosen, usable?.updatedAt, lost].join(" ")}
      busy={busy}
      blockedBy={blockedBy}
      describedBy={usable ? summaryId : undefined}
      ready={() => {
        setMissing(!usable);
        if (!usable) search.current?.focus();
        return !!usable;
      }}
      onConfirm={() => {
        if (usable) onMerge(usable._id);
      }}
    >
      <Field
        label="Szukaj wpisu, który zostaje"
        error={missing ? "Wyszukaj i wybierz wpis, który zostaje." : undefined}
      >
        <Input
          ref={search}
          type="search"
          value={text}
          disabled={busy}
          onChange={(event) => {
            setText(event.target.value);
            setMissing(false);
          }}
        />
      </Field>
      <p role="status" className="text-sm text-slate-600">
        {searchStatus(text.trim(), query !== text.trim(), rows?.length)}
      </p>
      {listed.length > 0 && (
        <fieldset>
          <legend className="sr-only">Wpis, który zostaje</legend>
          <ul className="space-y-2">
            {listed.map((row) => (
              <Choice
                key={row._id}
                row={row}
                name={name}
                checked={row._id === chosen}
                disabled={busy}
                onChoose={() => {
                  setChosen(row._id);
                  setMissing(false);
                }}
              />
            ))}
          </ul>
        </fieldset>
      )}
      <div role="status" className="text-sm wrap-anywhere">
        {chosen && target !== undefined && !usable && (
          <p>Wybranego wpisu nie można już użyć. Wybierz inny.</p>
        )}
        {usable && (
          <div id={summaryId} className="space-y-2">
            <p>
              Zostaje: „{usable.title}” ({detailsOf(usable)}).{" "}
              <NewTabLink to={`/panel/wpisy/${usable._id}`}>
                Otwórz ten wpis
              </NewTabLink>
            </p>
            <p>
              Znika: „{entry.title}” ({detailsOf(entry)}), czyli ten, który masz
              otwarty.
            </p>
            {lost && (
              <p className="text-amber-800">
                Uwaga: wybrany wpis {HIDDEN_REASONS[lost]}. Po scaleniu na
                stronie nie będzie tego, co jest na niej teraz.
              </p>
            )}
          </div>
        )}
      </div>
    </FinalAction>
  );
}
