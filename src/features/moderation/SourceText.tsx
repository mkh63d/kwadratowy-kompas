import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { Button } from "../../components/ui/Button";
import { useKeepsFocusClear } from "./useKeepsFocusClear";
import { useStickyHeight } from "./useStickyHeight";

// Focusing something inside the stuck strip must not scroll the page to clear the strip.
const IN_STRIP =
  "scroll-mt-[calc(-1*(var(--header-height)+var(--sticky-status-height,0px)+1rem))]";

/** The source text, within reach of every field below. It comes from outside: text, never markup. */
export function SourceText({
  text,
  open,
  onOpenChange,
}: {
  text: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const strip = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useStickyHeight(strip);
  useKeepsFocusClear(strip);

  // The item can be erased while the focus is on the button or in its text.
  useLayoutEffect(() => {
    const own = strip.current!;
    return () => {
      if (!own.contains(document.activeElement)) return;
      const fields = own.parentElement!;
      fields.querySelector<HTMLElement>("select, input")?.focus();
    };
  }, []);

  // The page behind hides its own copy while this one is open.
  useLayoutEffect(() => () => onOpenChange(false), [onOpenChange]);

  // Opened low on the screen, the text would otherwise stay below its edge.
  useEffect(() => {
    if (open) panel.current!.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Focus in a field stays there: the person is typing.
      if (panel.current!.contains(document.activeElement)) {
        toggle.current!.querySelector("button")!.focus();
      }
      onOpenChange(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open, onOpenChange]);

  return (
    <div
      ref={strip}
      data-strip
      className="bg-canvas sticky top-(--header-height) z-5 space-y-2 py-2"
    >
      <div ref={toggle}>
        <Button
          variant="secondary"
          className={`gap-2 ${IN_STRIP}`}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={(event) => {
            // Safari leaves the focus in a field, which the text could then cover.
            event.currentTarget.focus();
            onOpenChange(!open);
          }}
        >
          Pokaż tekst źródła
          <span aria-hidden="true">{open ? "▴" : "▾"}</span>
        </Button>
      </div>
      {open && (
        <div
          ref={panel}
          id={id}
          role="region"
          aria-label="Tekst źródła"
          tabIndex={0}
          className={`rounded-card bg-card p-card max-h-[40dvh] overflow-y-auto text-sm wrap-anywhere whitespace-pre-wrap forced-colors:border ${IN_STRIP}`}
        >
          {text}
        </div>
      )}
    </div>
  );
}
