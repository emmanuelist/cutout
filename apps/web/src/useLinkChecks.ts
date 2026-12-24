import { useEffect, useSyncExternalStore } from "react";
import type { Links } from "./wallet/links";

const LOOK_AGAIN_MS = 30_000;

/** Looks for payments now, then every half minute while a link of this wallet is still unpaid. */
export function useLinkChecks(links: Links, on: boolean) {
  const waiting = useSyncExternalStore(links.subscribe, () => links.waiting.length > 0);
  useEffect(() => {
    if (!on || !waiting) return;
    const look = () => {
      if (!document.hidden) void links.check();
    };
    look();
    const timer = setInterval(look, LOOK_AGAIN_MS);
    return () => {
      clearInterval(timer);
    };
  }, [links, on, waiting]);
}
