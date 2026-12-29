import {
  useConvexConnectionState,
  useMutation,
  usePaginatedQuery,
} from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button } from "../../components/ui/Button";
import { formatDateTime } from "../../lib/dates";
import { SubmitButton } from "../account/SubmitButton";
import { DISCARD_LABELS, QUEUE_LABELS, type QueueState } from "./labels";
import { LINK_CLASS } from "./linkClass";
import { PAGE_SIZE, PagedList } from "./PagedList";
import { useRowActions } from "./useRowActions";
import { viewFrom } from "./viewFrom";
import { ViewLinks } from "./ViewLinks";

type Row = FunctionReturnType<
  typeof api.moderation.queries.listRawItems
>["page"][number];

const WAITING_MESSAGE =
  "Brak połączenia. Zmiana wciąż czeka i dokończy się po powrocie sieci. Nie zamykaj ani nie odświeżaj tej strony.";

type Actions = {
  busy: ReadonlySet<string>;
  dismiss: (id: Id<"rawItems">) => void;
  reopen: (id: Id<"rawItems">) => void;
};

// Source name, excerpt and address come from outside: text only, never markup.
function RawRow({ item, actions }: { item: Row; actions: Actions }) {
  const at = item.postedAt ?? item.receivedAt;
  const textId = `raw-${item._id}`;
  const busy = actions.busy.has(item._id);
  // The second click of a double click may land on the row that moved up.
  const once = (action: () => void) => (event: { detail: number }) => {
    if (event.detail <= 1) action();
  };
  return (
    <>
      <p className="text-sm text-slate-600">
        {item.sourceName} · {item.postedAt ? "wysłano" : "otrzymano"}{" "}
        <time dateTime={new Date(at).toISOString()}>{formatDateTime(at)}</time>
        {item.discardReason && ` · ${DISCARD_LABELS[item.discardReason]}`}
      </p>
      <p id={textId} className="text-sm whitespace-pre-wrap">
        {item.erased ? "Treść tej pozycji została usunięta." : item.excerpt}
      </p>
      {item.state === "discarded" ? (
        !item.erased && (
          <SubmitButton
            type="button"
            variant="secondary"
            busy={busy}
            aria-describedby={textId}
            onClick={once(() => actions.reopen(item._id))}
          >
            Przywróć do kolejki
          </SubmitButton>
        )
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <Link
            to={`/panel/wpisy/nowy?${new URLSearchParams({ surowa: item._id })}`}
            aria-describedby={textId}
            className={`text-sm ${LINK_CLASS}`}
          >
            Utwórz wpis
          </Link>
          <SubmitButton
            type="button"
            variant="secondary"
            busy={busy}
            aria-describedby={textId}
            onClick={once(() => actions.dismiss(item._id))}
          >
            Odrzuć pozycję
          </SubmitButton>
        </div>
      )}
    </>
  );
}

function EmptyQueue() {
  const navigate = useNavigate();
  return (
    <div className="space-y-2">
      <p>Kolejka jest pusta.</p>
      <Button onClick={() => void navigate("/panel/wpisy/nowy")}>
        Dodaj wpis
      </Button>
    </div>
  );
}

// "The queue" is both open sections, so an empty one has to ask about the other.
function EmptySection({ state }: { state: QueueState }) {
  const other = state === "manual" ? "waiting_ai" : "manual";
  const rest = usePaginatedQuery(
    api.moderation.queries.listRawItems,
    state === "discarded" ? "skip" : { state: other },
    { initialNumItems: 1 },
  );
  if (state === "discarded") return <p>Nie ma odrzuconych pozycji.</p>;
  if (rest.results.length > 0) return <p>Nie ma tu żadnych pozycji.</p>;
  return rest.status === "Exhausted" ? <EmptyQueue /> : <p>Wczytuję…</p>;
}

function Section({ state, actions }: { state: QueueState; actions: Actions }) {
  const paged = usePaginatedQuery(
    api.moderation.queries.listRawItems,
    { state },
    { initialNumItems: PAGE_SIZE },
  );
  return (
    <PagedList paged={paged} empty={<EmptySection state={state} />}>
      {(item) => <RawRow item={item} actions={actions} />}
    </PagedList>
  );
}

export default function Queue() {
  const [params] = useSearchParams();
  const state = viewFrom(params.get("stan"), QUEUE_LABELS, "manual");
  const dismiss = useMutation(api.moderation.mutations.dismissRawItem);
  const reopen = useMutation(api.moderation.mutations.reopenRawItem);
  const { busy, notice, run } = useRowActions();
  const { isWebSocketConnected } = useConvexConnectionState();
  const waiting = busy.size > 0 && !isWebSocketConnected;
  const actions: Actions = {
    busy,
    dismiss: (rawItemId) =>
      void run(rawItemId, () => dismiss({ rawItemId }), "Pozycja odrzucona."),
    reopen: (rawItemId) =>
      void run(
        rawItemId,
        () => reopen({ rawItemId }),
        `Pozycja wróciła do sekcji „${QUEUE_LABELS.manual}”.`,
      ),
  };

  return (
    <div className="space-y-4">
      <ViewLinks
        label="Sekcje kolejki"
        param="stan"
        views={QUEUE_LABELS}
        current={state}
      />
      <h2 className="text-xl font-semibold">{QUEUE_LABELS[state]}</h2>
      {state === "waiting_ai" && (
        <p className="text-sm text-slate-600">
          AI jest wyłączone albo jeszcze nie skończyło. Możesz opisać te pozycje
          ręcznie.
        </p>
      )}
      {/* Sticky: the row that was acted on may be far down the page. */}
      <div role="status" className="sticky top-0 bg-white text-sm">
        {waiting ? (
          <p className="py-2 text-red-700">{WAITING_MESSAGE}</p>
        ) : (
          notice && (
            <p className={notice.failed ? "py-2 text-red-700" : "py-2"}>
              {notice.text}
            </p>
          )
        )}
      </div>
      <Section key={state} state={state} actions={actions} />
    </div>
  );
}
