import { useId, useLayoutEffect, useRef } from "react";
import { SubmitButton } from "../account/SubmitButton";
import { once } from "../moderation/once";
import { cannotTurnOn } from "./blocked";
import { ChangePanel } from "./ChangePanel";
import { isUnused, type SwitchState } from "./model";
import type { SwitchChange } from "./useSwitchChange";
import { Moment } from "./Moment";

const BLOCKED_MESSAGE =
  "Ta funkcja jeszcze nie działa, więc nie można jej włączyć.";
const ONE_WAY_MESSAGE =
  "Ta funkcja jeszcze nie działa. Po wyłączeniu nie włączysz jej tutaj ponownie.";

export function SwitchRow({
  row,
  name,
  fullName,
  description,
  heading: Heading,
  state,
  extraNote,
}: {
  row: SwitchState;
  name: string;
  fullName: string;
  description: string;
  heading: "h3" | "h4";
  state: SwitchChange;
  extraNote?: string;
}) {
  const noteId = useId();
  const panelId = useId();
  const blocked = cannotTurnOn(row.key);
  const off = blocked && !row.enabled;
  const target = state.change?.key === row.key ? state.change.target : null;
  const open = target !== null;
  const buttons = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  // The panel may have held the focus when it went away.
  useLayoutEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    const focused = document.activeElement;
    if (closed && (!focused || focused === document.body)) {
      buttons.current?.querySelector("button")?.focus();
    }
  }, [open]);

  const note = blocked
    ? row.enabled
      ? ONE_WAY_MESSAGE
      : BLOCKED_MESSAGE
    : isUnused(row.key)
      ? "Nic jeszcze nie korzysta z tego przełącznika."
      : extraNote;
  const inactive = off || state.busy;

  return (
    <li className="space-y-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-60 space-y-2 wrap-anywhere">
          <Heading className="text-base font-semibold">{name}</Heading>
          {description && (
            <p className="text-sm text-slate-600">{description}</p>
          )}
          {note && (
            <p id={noteId} className="text-sm font-medium">
              {note}
            </p>
          )}
          <p className="text-sm text-slate-600">
            {row.updatedAt === undefined ? (
              "Bez zmian od początku"
            ) : (
              <>
                Ostatnia zmiana: <Moment at={row.updatedAt} />
                {row.byEmail && `, ${row.byEmail}`}
              </>
            )}
          </p>
        </div>
        <div ref={buttons} className="flex items-center gap-4">
          <span className="text-sm font-semibold">
            {row.enabled ? "Włączony" : "Wyłączony"}
          </span>
          <SubmitButton
            type="button"
            variant="secondary"
            busy={false}
            aria-disabled={inactive}
            aria-expanded={off ? undefined : open}
            aria-controls={open ? panelId : undefined}
            aria-describedby={blocked || extraNote ? noteId : undefined}
            onClick={once(() => {
              if (!inactive) state.toggle(row.key, !row.enabled);
            })}
          >
            {row.enabled ? "Wyłącz" : "Włącz"}
            <span className="sr-only">: {fullName}</span>
          </SubmitButton>
        </div>
      </div>
      {open && (
        <ChangePanel
          id={panelId}
          switchKey={row.key}
          name={fullName}
          target={target}
          state={state}
        />
      )}
    </li>
  );
}
