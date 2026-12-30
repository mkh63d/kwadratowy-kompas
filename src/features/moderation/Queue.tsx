import {
  useConvexConnectionState,
  useMutation,
  usePaginatedQuery,
} from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { SubmitButton } from "../account/SubmitButton";
import { EmptyState } from "./EmptyState";
import { ItemDate } from "./ItemDate";
import { DISCARD_LABELS, QUEUE_LABELS, type QueueState } from "./labels";
import { LINK_CLASS } from "./linkClass";
import { PAGE_SIZE, PagedList } from "./PagedList";
import { useRowActions } from "./useRowActions";
import { StickyStatus } from "./StickyStatus";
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

// Source name and excerpt come from outside: text only, never markup.
function RawRow({ item, actions }: { item: Row; actions: Actions }) {
  const textId = `raw-${item._id}`;
  const filledId = `filled-${item._id}`;
  const busy = actions.busy.has(item._id);
  // The second click of a double click may land on the row that moved up.
  const once = (action: () => void) => (event: { detail: number }) => {
    if (event.detail <= 1) action();
  };
  return (
    <>
      <p className="text-muted text-sm">
        {item.sourceName}
        <ItemDate item={item} />
        {item.discardReason && ` · ${DISCARD_LABELS[item.discardReason]}`}
      </p>
      {item.filled && (
        <p className="text-sm">
          <span
            id={filledId}
            className="border-control inline-block rounded-xl border px-2 font-bold"
          >
            Wypełnione przez AI
          </span>
        </p>
      )}
      <p id={textId} className="line-clamp-10 text-sm whitespace-pre-wrap">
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
            aria-describedby={item.filled ? `${filledId} ${textId}` : textId}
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

// "The queue" is both open sections, so an empty one has to ask about the other.
function EmptySection({ state }: { state: QueueState }) {
  const other = state === "manual" ? "waiting_ai" : "manual";
  const rest = usePaginatedQuery(
    api.moderation.queries.listRawItems,
    state === "discarded" ? "skip" : { state: other },
    { initialNumItems: 1 },
  );
  const { results, status, loadMore } = rest;
  // The one row asked for can be handled by someone else before the end.
  useEffect(() => {
    if (status === "CanLoadMore" && results.length === 0) loadMore(1);
  }, [status, results.length, loadMore]);
  if (state === "discarded") return <p>Nie ma odrzuconych pozycji.</p>;
  if (results.length > 0) return <p>Nie ma tu żadnych pozycji.</p>;
  if (status !== "Exhausted") return <p>Wczytuję…</p>;
  return <EmptyState text="Kolejka jest pusta." />;
}

function Section({
  state,
  actions,
  isOwn,
}: {
  state: QueueState;
  actions: Actions;
  isOwn: (id: string) => boolean;
}) {
  const paged = usePaginatedQuery(
    api.moderation.queries.listRawItems,
    { state },
    { initialNumItems: PAGE_SIZE },
  );
  return (
    <PagedList
      paged={paged}
      empty={<EmptySection state={state} />}
      isOwn={isOwn}
    >
      {(item) => <RawRow item={item} actions={actions} />}
    </PagedList>
  );
}

export default function Queue() {
  const [params] = useSearchParams();
  const state = viewFrom(params.get("stan"), QUEUE_LABELS, "manual");
  const dismiss = useMutation(api.moderation.mutations.dismissRawItem);
  const reopen = useMutation(api.moderation.mutations.reopenRawItem);
  const { busy, done, failures, run, isOwn } = useRowActions(state);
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
        <p className="text-muted text-sm">
          AI jest wyłączone albo jeszcze nie skończyło. Możesz opisać te pozycje
          ręcznie.
        </p>
      )}
      <StickyStatus>
        {failures.map(([id, text]) => (
          <p key={id} className="error-text">
            {text}
          </p>
        ))}
        {waiting ? (
          <p className="error-text">{WAITING_MESSAGE}</p>
        ) : (
          done && <p className="py-2">{done}</p>
        )}
      </StickyStatus>
      <Section key={state} state={state} actions={actions} isOwn={isOwn} />
    </div>
  );
}
