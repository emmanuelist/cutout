import { useEffect } from "react";

/**
 * Keeps the screen on while there is work. Left alone, a phone switches it off within a minute or so, and a
 * page behind a dark screen stops, tunnel and all. Where the browser cannot or will not, nothing else changes.
 */
export function useAwake(atWork: boolean) {
  useEffect(() => {
    if (!atWork) return;
    // Missing in older browsers, whatever the types say.
    const { wakeLock } = navigator as Partial<Pick<Navigator, "wakeLock">>;
    let lock: WakeLockSentinel | undefined;
    let over = false;
    // The browser lets go by itself whenever the page is hidden, so it is asked again when the page is back.
    const keepOn = async () => {
      if (document.visibilityState !== "visible") return;
      const held = await wakeLock?.request("screen").catch(() => undefined);
      if (over) await held?.release();
      else lock = held;
    };
    const again = () => void keepOn();
    again();
    document.addEventListener("visibilitychange", again);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", again);
      void lock?.release();
    };
  }, [atWork]);
}
