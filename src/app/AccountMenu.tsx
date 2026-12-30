import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { NavLink } from "react-router";
import { MENU_LINK_CLASS } from "./menuLinkClass";
import type { RouteLink } from "./Layout";
import { SIGN_OUT_FAILED, useSignOut } from "./useSignOut";
import type { Viewer } from "./useViewer";

const SIGN_IN_LABEL = "Zaloguj się";

function SignOutButton({
  onPress,
  onFail,
  onRemovedFocused,
}: {
  onPress: () => void;
  onFail: () => void;
  onRemovedFocused: () => void;
}) {
  const { busy, failed, signOut } = useSignOut();
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = button.current;
    // A layout cleanup still runs with the button in the page, so its focus can be read.
    return () => {
      if (document.activeElement === element) onRemovedFocused();
    };
  }, [onRemovedFocused]);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-busy={busy}
        aria-disabled={busy}
        onClick={() => {
          onPress();
          void signOut().then((failure) => {
            if (failure) onFail();
          });
        }}
        className={`${MENU_LINK_CLASS} aria-disabled:border-control border-2 border-transparent not-aria-disabled:cursor-pointer aria-disabled:border-dashed max-md:hidden`}
      >
        Wyloguj
      </button>
      {/* Stays mounted: screen readers often skip a region that appears with its text. */}
      <div
        role="status"
        className={failed ? "basis-full text-right max-md:hidden" : "sr-only"}
      >
        {failed && <p className="error-text px-3 text-sm">{SIGN_OUT_FAILED}</p>}
      </div>
    </>
  );
}

export function AccountMenu({
  account,
  viewer: { state },
}: {
  account: RouteLink;
  viewer: Viewer;
}) {
  const signIn = useRef<HTMLAnchorElement>(null);
  const refocus = useRef(false);
  // Stable: the button's cleanup must run only when the button goes away.
  const askRefocus = useCallback(() => {
    refocus.current = true;
  }, []);
  useEffect(() => {
    if (state !== "signedOut" || !refocus.current) return;
    refocus.current = false;
    // The button that had the focus is gone. A page that moves the focus itself wins.
    if (document.activeElement === document.body) signIn.current?.focus();
  }, [state]);

  return (
    <div className="contents md:ml-auto md:flex md:flex-wrap md:justify-end md:gap-1">
      {state === "unknown" && (
        // Keeps the room, so that nothing moves for a reader who is not signed in.
        <span aria-hidden="true" className={`${MENU_LINK_CLASS} invisible`}>
          {SIGN_IN_LABEL}
        </span>
      )}
      {state === "signedOut" && (
        <NavLink ref={signIn} to={account.path} className={MENU_LINK_CLASS}>
          {SIGN_IN_LABEL}
        </NavLink>
      )}
      {state === "signedIn" && (
        <>
          <NavLink to={account.path} className={MENU_LINK_CLASS}>
            {account.label}
          </NavLink>
          <SignOutButton
            onPress={askRefocus}
            onFail={() => {
              refocus.current = false;
            }}
            onRemovedFocused={askRefocus}
          />
        </>
      )}
    </div>
  );
}
