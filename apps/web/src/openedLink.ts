import { useSyncExternalStore } from "react";
import { readLink, type LinkRead } from "./wallet/paymentLink";

const listeners = new Set<() => void>();
let current: LinkRead | undefined = readLink(location.hash);
let fresh = current !== undefined;

function set(next: LinkRead | undefined) {
  current = next;
  fresh = next !== undefined;
  for (const listener of listeners) listener();
}

addEventListener("hashchange", () => {
  // The page has other #links, to its own sections. Following one does not put the request away.
  const next = readLink(location.hash);
  if (next) set(next);
});

/**
 * The payment link this page was opened with, if any. It stays in the address bar, so a reload keeps
 * it, and a browser never sends that part of an address to a server.
 */
export const openedLink = {
  get state() {
    return current;
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Opens a link found in pasted text. Leaves everything as it was if there is none, or it cannot be used. */
  open: (text: string): LinkRead | undefined => {
    const hash = /#pay=[\w-]*/.exec(text)?.[0];
    const read = hash === undefined ? undefined : readLink(hash);
    if (hash !== undefined && read && "ok" in read) {
      history.replaceState(null, "", hash);
      set(read);
    }
    return read;
  },
  /** True once for each link that was opened: whoever shows it first takes the reader there. */
  takeFresh: (): boolean => {
    const was = fresh;
    fresh = false;
    return was;
  },
  clear: () => {
    history.replaceState(null, "", location.pathname + location.search);
    set(undefined);
  },
};

export const useOpenedLink = () => useSyncExternalStore(openedLink.subscribe, () => openedLink.state);
