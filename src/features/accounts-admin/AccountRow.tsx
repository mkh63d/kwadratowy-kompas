import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { formatDate } from "../../lib/dates";
import { SubmitButton } from "../account/SubmitButton";
import { once } from "../moderation/once";
import { accountName, ROLE_LABELS, type Account } from "./account";

export type PanelKind = "role" | "sessions";

export function AccountRow({
  account,
  own,
  opened,
  busy,
  onToggle,
  panel,
}: {
  account: Account;
  own: boolean;
  opened: PanelKind | null;
  busy: boolean;
  onToggle: (kind: PanelKind) => void;
  panel: ReactNode;
}) {
  const name = accountName(account);
  const panelId = useId();
  const row = useRef<HTMLDivElement>(null);
  const roleButton = useRef<HTMLDivElement>(null);
  const sessionsButton = useRef<HTMLDivElement>(null);

  // A closing panel takes the focused element with it.
  const wasOpened = useRef(opened);
  useLayoutEffect(() => {
    const was = wasOpened.current;
    wasOpened.current = opened;
    if (was === null || opened !== null) return;
    const active = document.activeElement;
    if (active !== document.body && !row.current?.contains(active)) return;
    const from = was === "role" ? roleButton : sessionsButton;
    from.current?.querySelector("button")?.focus();
  }, [opened]);

  const toggle = (kind: PanelKind, label: string, ref: typeof roleButton) => (
    <div ref={ref}>
      <SubmitButton
        type="button"
        variant="secondary"
        busy={false}
        aria-disabled={busy}
        aria-expanded={opened === kind}
        aria-controls={panelId}
        aria-label={`${label}: ${name}`}
        onClick={once(() => onToggle(kind))}
      >
        {label}
      </SubmitButton>
    </div>
  );

  return (
    <div
      ref={row}
      className="space-y-4"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || opened === null || busy) return;
        onToggle(opened);
      }}
    >
      <div className="space-y-2">
        <h2 className="text-base font-semibold">
          {account.email ?? "Konto bez adresu"}
        </h2>
        <p className="text-sm">
          {ROLE_LABELS[account.role].name}
          {own && " · To Ty"}
          {account.emailConfirmed
            ? " · E-mail potwierdzony"
            : " · E-mail niepotwierdzony"}
        </p>
        <p className="text-sm text-slate-600">
          Konto założono{" "}
          <time dateTime={new Date(account.createdAt).toISOString()}>
            {formatDate(account.createdAt)}
          </time>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {toggle("role", "Zmień rolę", roleButton)}
        {toggle("sessions", "Zakończ sesje", sessionsButton)}
      </div>
      <div id={panelId}>{panel}</div>
    </div>
  );
}
