import { requestLog } from "./requestLog";
import { createRoutedFetch } from "./routedFetch";
import { RoutedHttpClient } from "./sdkHttpClient";
import { tunnel } from "./tunnel";

let tail: Promise<unknown> = Promise.resolve();

/**
 * Runs large downloads one after another. Through a narrow tunnel, two or three at once can each
 * time out where one alone would arrive (seen 2026-12-20: the note list, the pool history and an
 * RPC read failing together). Each one's own time limit starts only when its turn comes.
 */
export function oneDownloadAtATime<T>(work: () => Promise<T>): Promise<T> {
  const turn = tail.then(work, work);
  tail = turn.catch(() => undefined);
  return turn;
}

/** A client for public lists that take minutes through the mixnet. */
export const downloadClient = (timeoutMs: number) =>
  new RoutedHttpClient(createRoutedFetch(tunnel, requestLog, timeoutMs), timeoutMs, oneDownloadAtATime);
