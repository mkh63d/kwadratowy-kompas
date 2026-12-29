import type { MouseEvent, RefObject } from "react";

export const MAIN_ID = "tresc";

export function SkipLink({
  target,
}: {
  target: RefObject<HTMLElement | null>;
}) {
  // Following the fragment would add a history entry and change the address.
  function skip(event: MouseEvent) {
    event.preventDefault();
    target.current?.focus({ preventScroll: true });
    // Honours `scroll-padding-top`; `focus()` alone leaves a part-visible target in place.
    target.current?.scrollIntoView?.();
  }
  return (
    <a
      href={`#${MAIN_ID}`}
      onClick={skip}
      className="border-ink bg-paper text-ink fixed top-2 left-2 z-20 inline-flex min-h-11 -translate-y-[200%] items-center rounded-3xl border-3 px-5 font-bold focus:translate-y-0"
    >
      Przejdź do treści
    </a>
  );
}
