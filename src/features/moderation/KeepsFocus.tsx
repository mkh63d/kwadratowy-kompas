import { useLayoutEffect, useRef, type ReactNode } from "react";

/** For a control that can disappear while it has the focus, which must not go with it. */
export function KeepsFocus({
  onRemovedWithFocus,
  children,
}: {
  onRemovedWithFocus: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const own = box.current!;
    return () => {
      if (own.contains(document.activeElement)) onRemovedWithFocus();
    };
  }, [onRemovedWithFocus]);

  return <div ref={box}>{children}</div>;
}
