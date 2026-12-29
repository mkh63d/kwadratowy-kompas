import {
  useConvexConnectionState,
  usePaginatedQuery,
  useQuery,
} from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { PAGE_SIZE, PagedList } from "../moderation/PagedList";
import type { Account } from "./account";
import { AccountRow, type PanelKind } from "./AccountRow";
import { RolePanel } from "./RolePanel";
import { SessionsPanel } from "./SessionsPanel";
import { useAccountActions } from "./useAccountActions";

const WAITING_MESSAGE =
  "Brak połączenia. Zmiana wciąż czeka i dokończy się po powrocie sieci. Nie zamykaj ani nie odświeżaj tej strony.";

function RegistrationWarning() {
  const open = useQuery(api.switches.queries.publicState, {})?.registration;
  return (
    <div role="status">
      {open && (
        <p className="rounded-md border border-amber-300 bg-amber-100 p-4 text-sm text-amber-900">
          Rejestracja jest włączona: każdy może teraz założyć konto. Wyłącz ją,
          gdy nowa osoba potwierdzi kod.
        </p>
      )}
    </div>
  );
}

export default function Accounts() {
  const paged = usePaginatedQuery(
    api.accounts.queries.listAccounts,
    {},
    { initialNumItems: PAGE_SIZE },
  );
  const ownEmail = useQuery(api.accounts.queries.me, {})?.email;
  const { busy, done, failure, reset, changeRole, endAll } =
    useAccountActions();
  const [opened, setOpened] = useState<{
    userId: Id<"users">;
    kind: PanelKind;
  } | null>(null);
  const { isWebSocketConnected } = useConvexConnectionState();

  const toggle = (userId: Id<"users">) => (kind: PanelKind) => {
    if (busy) return;
    reset();
    setOpened((now) =>
      now?.userId === userId && now.kind === kind ? null : { userId, kind },
    );
  };

  // Not `toggle`: the result of an action has to stay on the screen.
  const close = () => setOpened(null);

  function row(account: Account) {
    const own = ownEmail !== undefined && account.email === ownEmail;
    const kind = opened?.userId === account.userId ? opened.kind : null;
    const shared = { account, own, busy, failure };
    return (
      <AccountRow
        account={account}
        own={own}
        opened={kind}
        busy={busy}
        onToggle={toggle(account.userId)}
        panel={
          kind === "role" ? (
            <RolePanel
              {...shared}
              onSave={(role) => changeRole(account, role, close)}
              onCancel={() => !busy && close()}
            />
          ) : kind === "sessions" ? (
            <SessionsPanel
              {...shared}
              onConfirm={() => endAll(account, own, close)}
              onCancel={() => !busy && close()}
            />
          ) : null
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <RegistrationWarning />
      {/* Sticky: the row that was acted on may be far down the page. */}
      <div
        role="status"
        className="sticky top-0 bg-white text-sm wrap-anywhere"
      >
        {busy && !isWebSocketConnected ? (
          <p className="py-2 text-red-700">{WAITING_MESSAGE}</p>
        ) : (
          done && <p className="py-2">{done}</p>
        )}
      </div>
      <PagedList
        paged={{
          ...paged,
          results: paged.results.map((account) => ({
            ...account,
            _id: account.userId,
          })),
        }}
        empty={<p>Nie ma jeszcze kont.</p>}
      >
        {row}
      </PagedList>
    </div>
  );
}
