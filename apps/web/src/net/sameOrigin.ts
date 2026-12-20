// Reads one of Cutout's own static files. Same-origin only: an outside URL is refused here, and
// the CSP refuses it again. Everything that talks to another host goes over the Nym tunnel.
/* eslint-disable no-restricted-globals -- src/net is the one place allowed to open a connection */
export async function fetchOwnFile(path: string, timeoutMs = 60_000): Promise<Uint8Array> {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin) throw new Error(`Not one of our own files: ${url.origin}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`${url.pathname} returned ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

const kept = new Map<string, Promise<Uint8Array>>();

/** One of our own files, downloaded once per visit. A failed download is tried again next time. */
export function ownFile(path: string): Promise<Uint8Array> {
  let file = kept.get(path);
  if (!file) {
    file = fetchOwnFile(path);
    kept.set(path, file);
    file.catch(() => kept.delete(path));
  }
  return file;
}
