import { usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import { isEventType } from "../../../convex/lib/entryDates";
import type { EntryStatus } from "../../../convex/lib/enums";
import { Button } from "../../components/ui/Button";
import { formatDateRange, formatDateTime } from "../../lib/dates";
import { STATUS_LABELS, TYPE_LABELS } from "./labels";
import { LINK_CLASS } from "./linkClass";
import { PAGE_SIZE, PagedList } from "./PagedList";
import { viewFrom } from "./viewFrom";
import { ViewLinks } from "./ViewLinks";

type Row = FunctionReturnType<
  typeof api.moderation.queries.listEntries
>["page"][number];

function MainDate({ entry }: { entry: Row }) {
  const { type, startsAt, endsAt, deadline } = entry;
  if (type === "news") return null;
  if (isEventType(type) && startsAt !== undefined) {
    return (
      <time dateTime={new Date(startsAt).toISOString()}>
        {formatDateRange(startsAt, endsAt)}
      </time>
    );
  }
  const until = deadline ?? endsAt;
  if (until === undefined) return "Bez terminu";
  return (
    <>
      Do{" "}
      <time dateTime={new Date(until).toISOString()}>
        {formatDateTime(until, "end")}
      </time>
    </>
  );
}

function EntryRow({ entry }: { entry: Row }) {
  return (
    <>
      <p className="text-sm text-slate-600">
        {TYPE_LABELS[entry.type]} · {entry.sourceName}
        {entry.sponsored && " · Sponsorowane"}
      </p>
      <h2 className="text-base font-semibold">
        <Link to={`/panel/wpisy/${entry._id}`} className={LINK_CLASS}>
          {entry.title}
        </Link>
      </h2>
      <p className="text-sm">
        <MainDate entry={entry} />
      </p>
      <p className="text-sm text-slate-600">
        Ostatnia zmiana:{" "}
        <time dateTime={new Date(entry.updatedAt).toISOString()}>
          {formatDateTime(entry.updatedAt)}
        </time>
      </p>
    </>
  );
}

function Empty() {
  const navigate = useNavigate();
  return (
    <div className="space-y-2">
      <p>Nie ma tu żadnych wpisów.</p>
      <Button onClick={() => void navigate("/panel/wpisy/nowy")}>
        Dodaj wpis
      </Button>
    </div>
  );
}

function Entries({ status }: { status: EntryStatus }) {
  const paged = usePaginatedQuery(
    api.moderation.queries.listEntries,
    { status },
    { initialNumItems: PAGE_SIZE },
  );
  return (
    <PagedList paged={paged} empty={<Empty />}>
      {(entry) => <EntryRow entry={entry} />}
    </PagedList>
  );
}

export default function EntryList() {
  const [params] = useSearchParams();
  const status = viewFrom(params.get("status"), STATUS_LABELS, "pending");
  return (
    <div className="space-y-4">
      <ViewLinks
        label="Status wpisów"
        param="status"
        views={STATUS_LABELS}
        current={status}
      />
      <Entries key={status} status={status} />
    </div>
  );
}
