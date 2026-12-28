import { useEffect, useRef, useState } from "react";

/** One request at a time; an answer that arrives after unmounting is ignored. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit<T>(
    call: () => Promise<T>,
    done: (value: T) => void,
    failed: (error: unknown) => void,
  ) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const value = await call();
      if (mounted.current) done(value);
    } catch (error) {
      if (mounted.current) failed(error);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return { busy, submit };
}
