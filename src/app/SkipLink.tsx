import type { MouseEvent, RefObject } from "react";

export const MAIN_ID = "tresc";

// A focusable `main` would take the focus on any click inside it, so it is one only
// until the focus or the pointer moves on.
function focusUntilLeft(main: HTMLElement) {
  function release() {
    main.removeAttribute("tabindex");
    main.removeEventListener("blur", onBlur);
    main.removeEventListener("pointerdown", release);
  }
  function onBlur() {
    // Switching windows blurs too, but leaves the element active.
    if (document.activeElement !== main) release();
  }
  main.tabIndex = -1;
  main.addEventListener("blur", onBlur);
  main.addEventListener("pointerdown", release);
  main.focus({ preventScroll: true });
}

export function SkipLink({
  target,
}: {
  target: RefObject<HTMLElement | null>;
}) {
  // Following the fragment would add a history entry and change the address.
  function skip(event: MouseEvent) {
    event.preventDefault();
    const main = target.current;
    if (!main) return;
    focusUntilLeft(main);
    // Honours `scroll-padding-top`; `focus()` alone leaves a part-visible target in place.
    main.scrollIntoView?.();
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
