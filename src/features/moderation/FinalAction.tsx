import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Card } from "../../components/ui/Card";
import { SubmitButton } from "../account/SubmitButton";
import { once } from "./once";

/** An action that cannot be undone: asked for once, then confirmed in the page. */
export function FinalAction({
  title,
  warning,
  label,
  confirmLabel,
  version,
  blockedBy,
  describedBy,
  busy,
  ready = () => true,
  onConfirm,
  children,
}: {
  title: string;
  warning: string;
  label: string;
  confirmLabel: string;
  /** What the person saw when asking; any change takes the confirmation back. */
  version: string;
  /** The id of the note that says why the action is off. */
  blockedBy?: string;
  /** The id of what the confirmation is about, read out with its button. */
  describedBy?: string;
  busy: boolean;
  ready?: () => boolean;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const headingId = useId();
  const warningId = useId();
  const [askedAt, setAskedAt] = useState<string | null>(null);
  if (askedAt !== null && (askedAt !== version || blockedBy)) setAskedAt(null);
  const asked = askedAt !== null;
  const off = busy || blockedBy !== undefined;
  const buttons = useRef<HTMLDivElement>(null);
  const wasAsked = useRef(false);

  // Each step replaces the button that had the focus. The first button of the new
  // step is the harmless one: it asks, or it backs out.
  useLayoutEffect(() => {
    if (wasAsked.current === asked) return;
    wasAsked.current = asked;
    const focused = document.activeElement;
    if (asked || !focused || focused === document.body) {
      buttons.current?.querySelector("button")?.focus();
    }
  }, [asked]);

  const described = [warningId, describedBy, blockedBy]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        if (event.key === "Escape") setAskedAt(null);
      }}
    >
      <Card className="space-y-4">
        <h2 id={headingId} className="text-base font-semibold">
          {title}
        </h2>
        <p id={warningId} className="text-sm">
          {warning}
        </p>
        {children}
        <div ref={buttons} className="flex flex-wrap gap-2">
          {asked ? (
            <>
              <SubmitButton
                key="cancel"
                type="button"
                variant="secondary"
                busy={false}
                onClick={once(() => setAskedAt(null))}
              >
                Anuluj
              </SubmitButton>
              <SubmitButton
                key="confirm"
                type="button"
                variant="danger"
                busy={busy}
                aria-describedby={described}
                onClick={once(() => {
                  setAskedAt(null);
                  onConfirm();
                })}
              >
                {confirmLabel}
              </SubmitButton>
            </>
          ) : (
            <SubmitButton
              key="ask"
              type="button"
              variant="danger"
              busy={busy}
              aria-disabled={off}
              aria-describedby={described}
              onClick={once(() => {
                if (!off && ready()) setAskedAt(version);
              })}
            >
              {label}
            </SubmitButton>
          )}
        </div>
      </Card>
    </section>
  );
}
