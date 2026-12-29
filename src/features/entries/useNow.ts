import { useEffect, useState } from "react";

const TICK_MS = 30_000;

/** The current time, refreshed so that labels such as "Trwa" do not go stale. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, TICK_MS);
    // Timers of a hidden or sleeping tab run late.
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}
