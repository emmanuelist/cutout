import { BSC } from "../wallet/networks";

/** One real request the wallet makes, timed directly and through Nym. */
export type Flow = {
  key: "block" | "approval" | "relayer";
  name: string;
  /** What the wallet uses it for. */
  use: string;
  url: string;
  init?: RequestInit;
  /** The answer is the real thing, not an error page. */
  ok: (body: unknown) => boolean;
};

/** An echo service: it answers with the IP address it saw the request come from. */
export const ECHO_URL = "https://api.ipify.org?format=json";

export const FLOWS: readonly Flow[] = [
  {
    key: "block",
    name: "BNB Chain's latest block",
    use: "every balance and receipt read",
    url: BSC.rpc,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
    },
    ok: (body) => typeof (body as { result?: unknown }).result === "string",
  },
  {
    key: "approval",
    name: "0xbow’s approved-list root",
    use: "checking that a deposit is approved",
    url: `${BSC.aspUrl}/association-set/root?chainId=${String(BSC.id)}&entrypoint=${BSC.deployment.entrypointAddress}`,
    ok: (body) => typeof (body as { root?: unknown }).root === "string",
  },
  {
    key: "relayer",
    name: "The relayer’s fees and limits",
    use: "pricing a private withdrawal",
    url: `${BSC.relayer.url}/v1/details`,
    ok: (body) => typeof body === "object" && body !== null,
  },
];

/** Every host this page may reach directly, and only these: the measure page's policy lists them. */
export const DIRECT_ORIGINS = [ECHO_URL, ...FLOWS.map((flow) => flow.url)].map((url) => new URL(url).origin);

/** How many times each flow is timed each way; the middle time is the one shown. */
export const ROUNDS = 3;

export const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

export type Timing = { ms: number } | { failed: string };

/**
 * Times one flow ROUNDS times, one after another, with the fetch given: the browser's own for
 * "directly", the routed one for "through Nym". A round that fails is reported, not retried.
 */
export async function time(flow: Flow, send: typeof fetch): Promise<Timing> {
  const times: number[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const started = performance.now();
    try {
      const response = await send(flow.url, { ...flow.init, cache: "no-store" });
      const body: unknown = await response.json();
      if (!response.ok || !flow.ok(body)) return { failed: `answered ${String(response.status)}` };
    } catch {
      return { failed: "no answer" };
    }
    times.push(performance.now() - started);
  }
  return { ms: median(times) };
}

/** The IP address the echo service saw, or why there is none. */
export async function seenIp(send: typeof fetch): Promise<{ ip: string } | { failed: string }> {
  try {
    const response = await send(ECHO_URL, { cache: "no-store" });
    const { ip } = (await response.json()) as { ip?: unknown };
    return typeof ip === "string" ? { ip } : { failed: "no address in the answer" };
  } catch {
    return { failed: "no answer" };
  }
}
