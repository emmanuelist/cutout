// Reads one of Cutout's own static files. Same-origin only: an outside URL is refused here, and
// the CSP refuses it again. Everything that talks to another host goes over the Nym tunnel.
/* eslint-disable no-restricted-globals -- src/net is the one place allowed to open a connection */
export async function fetchOwnFile(path: string, timeoutMs = 60_000, priority: RequestPriority = "auto"): Promise<Uint8Array> {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin) throw new Error(`Not one of our own files: ${url.origin}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), priority });
  if (!response.ok) throw new Error(`${url.pathname} returned ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

const kept = new Map<string, Promise<Uint8Array>>();

/** One of our own large files, downloaded once per visit, behind whatever the page needs. A failed download is tried again next time. */
export function ownFile(path: string): Promise<Uint8Array> {
  let file = kept.get(path);
  if (!file) {
    file = fetchOwnFile(path, 240_000, "low");
    kept.set(path, file);
    file.catch(() => kept.delete(path));
  }
  return file;
}

/** A file the page did not download when it loaded, so it is not fetched now either. */
export class NotDownloaded extends Error {
  override name = "NotDownloaded";
}

let ahead: Promise<void> | undefined;

/**
 * Downloads files every visitor gets when the page loads, one at a time, after `first`. Files asked for
 * while this runs are the same downloads, not new ones.
 */
export function downloadAhead(paths: readonly string[], first: () => Promise<unknown> = () => Promise.resolve()): Promise<void> {
  ahead ??= (async () => {
    await first().catch(() => undefined);
    for (const path of paths) await ownFile(path).catch(() => undefined);
  })();
  return ahead;
}

/**
 * One of our own large files, only if the page-load download got it, waiting for that download if it
 * is still running. Fetching it later, at the moment it is needed, would tell this site's host when
 * that moment was: for a withdrawal, your IP beside the time it reaches the chain.
 */
export async function heldFile(path: string): Promise<Uint8Array> {
  const now = kept.get(path);
  if (now) return now;
  if (ahead) await ahead;
  const later = kept.get(path);
  if (!later) throw new NotDownloaded(path);
  return later;
}
