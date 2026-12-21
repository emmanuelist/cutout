import { GATEWAYS, type Gateway } from "./gateways";
import type { FromWorker, ToWorker } from "./tunnelMessages";

/**
 * How much decoy traffic the client sends. "full" sends at a constant rate (about 98 KB/s up), so
 * someone watching your own connection cannot tell when you make a request. "light" drops that
 * (about 18 KB/s) for connections that cannot carry it. What servers see is the same in both.
 */
export type Cover = "full" | "light";

export type TunnelState =
  | { phase: "closed" }
  | { phase: "opening"; step: "loading" | "connecting"; gateway: Gateway; cover: Cover; startedAt: number }
  | { phase: "open"; gateway: Gateway; cover: Cover; openedInMs: number }
  | { phase: "down"; reason: string };

/** A gateway the Nym client was told to connect to. It can see your IP even if the attempt failed. */
export type GatewayAttempt = { host: string; at: number };

/** Nothing was sent: the tunnel was not open when the request was made. */
export class TunnelNotOpen extends Error {
  override name = "TunnelNotOpen";
  constructor() {
    super("The Nym tunnel is not open, so nothing was sent.");
  }
}

/** The tunnel dropped, or we stopped waiting, after the request had been handed to it. */
export class RequestInterrupted extends Error {
  override name = "RequestInterrupted";
}

export type TunnelResponse = {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ArrayBuffer;
};
export type TunnelRequest = Omit<Extract<ToWorker, { type: "fetch" }>, "id" | "type">;

type Pending = { resolve: (r: TunnelResponse) => void; reject: (e: Error) => void };
type WorkerLike = Pick<Worker, "postMessage" | "terminate" | "addEventListener">;

// Separate limits: the client is a 5.5 MB download, which a slow line may need minutes for.
export const LOAD_TIMEOUT_MS = 240_000;
export const OPEN_TIMEOUT_MS = 60_000;
/** How long the tunnel may stay quiet, with a request waiting, before it is tested. */
export const QUIET_MS = 60_000;
/** How long the test read may take before the tunnel counts as silent and is closed. */
export const PROBE_MS = 90_000;
const WATCH_EVERY_MS = 10_000;
const CLIENT_PREFIX = "cutout-";

const startWorker = (): WorkerLike =>
  new Worker(new URL("./tunnel.worker.ts", import.meta.url), { type: "module", name: "nym" });

// A reused Nym identity lets a gateway link two visits. Every open uses a new one, and the
// client's stored keys from earlier opens are deleted.
async function forgetOldIdentities() {
  if (typeof indexedDB === "undefined" || !("databases" in indexedDB)) return;
  for (const { name } of await indexedDB.databases()) {
    if (name?.includes(CLIENT_PREFIX)) indexedDB.deleteDatabase(name);
  }
}

export class Tunnel {
  #state: TunnelState = { phase: "closed" };
  #worker: WorkerLike | undefined;
  #run = 0;
  #attempts: readonly GatewayAttempt[] = [];
  #nextId = 1;
  readonly #pending = new Map<number, Pending>();
  #lastHeard = 0;
  #probing = false;
  #watcher: ReturnType<typeof setInterval> | undefined;
  #probe: (() => Promise<void>) | undefined;
  readonly #listeners = new Set<() => void>();
  readonly #start: () => WorkerLike;
  readonly #gateways: readonly Gateway[];

  constructor(start: () => WorkerLike = startWorker, gateways: readonly Gateway[] = GATEWAYS) {
    this.#start = start;
    this.#gateways = gateways;
  }

  get state(): TunnelState {
    return this.#state;
  }

  /** Every gateway attempt since the page loaded. Closing the tunnel does not clear it. */
  get attempts(): readonly GatewayAttempt[] {
    return this.#attempts;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /**
   * A big download sends nothing back until it is whole, so a tunnel that has gone silent looks
   * the same as a slow one. When a request is waiting and nothing has come back for QUIET_MS, this
   * small read is sent too: if it answers, the tunnel is alive; if not, the tunnel is closed and
   * says so, rather than leaving the user waiting out the long download's time limit.
   */
  watchWith(probe: () => Promise<void>): void {
    this.#probe = probe;
  }

  /** Opens the tunnel, trying each pinned gateway once in random order. */
  async open(cover: Cover = "full"): Promise<void> {
    if (this.#state.phase === "opening" || this.#state.phase === "open") return;
    const run = ++this.#run;
    const startedAt = Date.now();
    const order = [...this.#gateways].sort(() => Math.random() - 0.5);
    let reason = "no gateway available";
    for (const gateway of order) {
      const step = (name: "loading" | "connecting") => {
        this.#set({ phase: "opening", step: name, gateway, cover, startedAt });
      };
      step("loading");
      const failure = await this.#tryGateway(gateway, cover, run, () => {
        step("connecting");
      });
      if (run !== this.#run) return; // closed while opening
      if (failure === undefined) {
        this.#set({ phase: "open", gateway, cover, openedInMs: Date.now() - startedAt });
        this.#lastHeard = Date.now();
        this.#watcher = setInterval(() => {
          this.#check(run);
        }, WATCH_EVERY_MS);
        return;
      }
      reason = failure;
      this.#kill("The tunnel did not open.");
    }
    this.#set({ phase: "down", reason });
  }

  close(): void {
    this.#run += 1;
    this.#kill("The tunnel was closed.");
    this.#set({ phase: "closed" });
  }

  /** Sends one request through the tunnel. Refuses, sending nothing, unless it is open. */
  send(request: TunnelRequest, signal: AbortSignal): Promise<TunnelResponse> {
    const worker = this.#worker;
    if (this.#state.phase !== "open" || !worker) return Promise.reject(new TunnelNotOpen());
    if (signal.aborted) return Promise.reject(new DOMException("Aborted before sending", "AbortError"));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        settle();
        // The client cannot recall a request it already has, so the outcome is unknown.
        reject(new RequestInterrupted("No answer in time. The request may still have gone through."));
      };
      const settle = () => {
        this.#pending.delete(id);
        signal.removeEventListener("abort", onAbort);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.#pending.set(id, {
        resolve: (response) => {
          settle();
          resolve(response);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      });
      worker.postMessage({ type: "fetch", id, ...request } satisfies ToWorker);
    });
  }

  /** Resolves to undefined once open, or to the reason it did not open. */
  async #tryGateway(
    gateway: Gateway,
    cover: Cover,
    run: number,
    onLoaded: () => void,
  ): Promise<string | undefined> {
    await forgetOldIdentities().catch(() => undefined);
    if (run !== this.#run) return "closed";
    const worker = this.#start();
    this.#worker = worker;
    return new Promise((resolve) => {
      let timer = setTimeout(() => {
        resolve("The Nym client did not download in time.");
      }, LOAD_TIMEOUT_MS);
      const finish = (result: string | undefined) => {
        clearTimeout(timer);
        resolve(result);
      };
      worker.addEventListener("error", () => {
        finish("The Nym client could not start.");
        if (this.#worker === worker) this.#drop("The Nym client stopped.");
      });
      worker.addEventListener("message", (event) => {
        const message = (event as MessageEvent<FromWorker>).data;
        if (this.#worker !== worker) {
          finish("closed");
        } else if (message.type === "loaded") {
          clearTimeout(timer);
          // The client's own timeout covers only part of the setup, so this one covers all of it.
          timer = setTimeout(() => {
            resolve("The gateway did not answer in time.");
          }, OPEN_TIMEOUT_MS);
          this.#attempts = [...this.#attempts, { host: gateway.host, at: Date.now() }];
          onLoaded();
          worker.postMessage({
            type: "open",
            gateway: gateway.identity,
            clientId: `${CLIENT_PREFIX}${crypto.randomUUID()}`,
            cover,
            timeoutMs: OPEN_TIMEOUT_MS,
          } satisfies ToWorker);
        } else if (message.type === "open") {
          finish(undefined);
        } else if (message.type === "down") {
          finish(message.reason);
          this.#drop(message.reason);
        } else if (message.type === "response") {
          this.#lastHeard = Date.now();
          this.#pending.get(message.id)?.resolve(message);
        } else {
          this.#lastHeard = Date.now();
          this.#pending.get(message.id)?.reject(new Error(message.message));
        }
      });
    });
  }

  #check(run: number) {
    const probe = this.#probe;
    if (run !== this.#run || this.#state.phase !== "open" || !probe || this.#probing) return;
    if (this.#pending.size === 0 || Date.now() - this.#lastHeard < QUIET_MS) return;
    this.#probing = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("silent"));
      }, PROBE_MS);
    });
    Promise.race([probe(), late])
      .then(
        () => {
          if (run === this.#run) this.#lastHeard = Date.now();
        },
        () => {
          if (run === this.#run) this.#drop("exit_silent");
        },
      )
      .finally(() => {
        clearTimeout(timer);
        this.#probing = false;
      });
  }

  /** An open tunnel failed. It stays down until the user reopens it. */
  #drop(reason: string) {
    if (this.#state.phase !== "open") return;
    this.#kill("The tunnel dropped.");
    this.#set({ phase: "down", reason });
  }

  #kill(reason: string) {
    clearInterval(this.#watcher);
    this.#watcher = undefined;
    this.#worker?.terminate();
    this.#worker = undefined;
    for (const { reject } of [...this.#pending.values()]) {
      reject(new RequestInterrupted(`${reason} The request may still have gone through.`));
    }
  }

  #set(state: TunnelState) {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}

/** The app's one tunnel. */
export const tunnel = new Tunnel();
