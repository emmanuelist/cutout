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
  | { phase: "opening"; step: "loading" | "connecting" | "checking"; gateway: Gateway; cover: Cover; startedAt: number }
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

type Sender = { send: (request: TunnelRequest, signal: AbortSignal) => Promise<TunnelResponse> };
/**
 * A small read sent through the tunnel. Resolves if anything comes back. "opening" is the first one
 * through a new exit; "keep-alive" is one sent because the tunnel has been quiet.
 */
export type Probe = (via: Sender, why: "opening" | "keep-alive") => Promise<void>;

type Pending = { resolve: (r: TunnelResponse) => void; reject: (e: Error) => void };
type WorkerLike = Pick<Worker, "postMessage" | "terminate" | "addEventListener">;

// Separate limits: the client is a 5.5 MB download, which a slow line may need minutes for.
export const LOAD_TIMEOUT_MS = 240_000;
export const OPEN_TIMEOUT_MS = 60_000;
/** A Nym exit forgets a client that has sent it nothing for this long, and never says so (docs/CONTEXT.md). */
const EXIT_FORGETS_MS = 60_000;
/** After this long without an answer, the tunnel sends a small read, well before the exit forgets it. */
export const QUIET_MS = 40_000;
/** If that read brings nothing back, another goes out after this long. */
const ASK_AGAIN_MS = 15_000;
/** How long the silence may then last. A big download can hold up a small read, so it gets longer. */
export const PATIENCE_MS = { idle: 30_000, busy: 90_000 };
/** How long a new exit has to pass on its first answer. Working ones took 5 to 8 s (2026-12-24). */
export const FIRST_ANSWER_MS = 20_000;
/** How many silent exits in a row before the fault is taken to be elsewhere, such as a slow line. */
const EXITS_TO_TRY = 3;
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
  #lastTick = 0;
  #lastHeard = 0;
  #lastAsked = 0;
  /** When a silent tunnel is closed, set once it has been asked. */
  #giveUpAt: number | undefined;
  #probe: Probe | undefined;
  /** For the probe alone: it may go out before the tunnel is called open. */
  readonly #ownReads: Sender = { send: (request, signal) => this.#post(request, signal) };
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
   * Gives the tunnel the small read it sends through itself: once before it is called open, and then
   * whenever nothing has come back for QUIET_MS. That keeps an idle tunnel alive, because the exit
   * hears from it, and finds a dead one, which otherwise looks the same as an idle or a slow one.
   */
  watchWith(probe: Probe): void {
    this.#probe = probe;
  }

  /**
   * Opens the tunnel, trying the pinned gateways in random order. It counts as open only once an
   * answer has come back through it: an exit can accept the connection and then pass nothing on.
   */
  async open(cover: Cover = "full"): Promise<void> {
    if (this.#state.phase === "opening" || this.#state.phase === "open") return;
    const run = ++this.#run;
    const startedAt = Date.now();
    const gateways = [...this.#gateways].sort(() => Math.random() - 0.5);
    let gateway = gateways.shift();
    let silentExits = 0;
    let reason = "no gateway available";
    while (gateway) {
      const opening = { phase: "opening", gateway, cover, startedAt } as const;
      this.#set({ ...opening, step: "loading" });
      const failure = await this.#tryGateway(gateway, cover, run, () => {
        this.#set({ ...opening, step: "connecting" });
      });
      if (run !== this.#run) return; // closed while opening
      if (failure !== undefined) {
        this.#kill("The tunnel did not open.");
        reason = failure;
        gateway = gateways.shift();
        continue;
      }
      this.#set({ ...opening, step: "checking" });
      const heard = await this.#answers(FIRST_ANSWER_MS);
      if (run !== this.#run) return;
      if (heard) {
        this.#set({ phase: "open", gateway, cover, openedInMs: Date.now() - startedAt });
        this.#hear();
        return;
      }
      // Not the gateway's fault, so the next exit is reached through the same one: a new gateway
      // would be one more operator that sees the IP. The client picks the exit, at random.
      this.#kill("Nothing came back through this Nym exit.");
      silentExits += 1;
      if (silentExits === EXITS_TO_TRY) {
        reason = cover === "full" ? "nothing_came_back_with_cover" : "no_exit_answered";
        break;
      }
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
    if (this.#state.phase !== "open") return Promise.reject(new TunnelNotOpen());
    return this.#post(request, signal);
  }

  #post(request: TunnelRequest, signal: AbortSignal): Promise<TunnelResponse> {
    const worker = this.#worker;
    if (!worker) return Promise.reject(new TunnelNotOpen());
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
          this.#lastTick = Date.now();
          finish(undefined);
        } else if (message.type === "down") {
          finish(message.reason);
          this.#drop(message.reason);
        } else if (message.type === "tick") {
          this.#tick(message.at);
        } else if (message.type === "response") {
          this.#hear();
          this.#pending.get(message.id)?.resolve(message);
        } else {
          // Most errors are the client giving up on an answer, so they are no sign of life.
          this.#pending.get(message.id)?.reject(new Error(message.message));
        }
      });
    });
  }

  /** Something came back through the exit. */
  #hear() {
    this.#lastHeard = Date.now();
    this.#giveUpAt = undefined;
  }

  #tick(at: number) {
    const gap = at - this.#lastTick;
    this.#lastTick = at;
    if (this.#state.phase !== "open" || !this.#probe) return;
    const now = Date.now();
    // The worker's own clock stood still, so nothing was sent and the exit has forgotten us.
    if (gap > EXIT_FORGETS_MS) this.#drop("slept");
    else if (this.#giveUpAt !== undefined && now >= this.#giveUpAt) this.#drop("exit_silent");
    else if (now - this.#lastHeard >= QUIET_MS && now - this.#lastAsked >= ASK_AGAIN_MS) {
      this.#giveUpAt ??= now + (this.#pending.size > 0 ? PATIENCE_MS.busy : PATIENCE_MS.idle);
      this.#lastAsked = now;
      const run = this.#run;
      this.#probe(this.#ownReads, "keep-alive").then(
        () => {
          if (run === this.#run) this.#hear();
        },
        () => undefined,
      );
    }
  }

  /** Sends the small read and says whether anything came back in time. */
  async #answers(limitMs: number): Promise<boolean> {
    if (!this.#probe) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => {
        resolve(false);
      }, limitMs);
    });
    const read = this.#probe(this.#ownReads, "opening").then(
      () => true,
      () => false,
    );
    const heard = await Promise.race([read, late]);
    clearTimeout(timer);
    return heard;
  }

  /** An open tunnel failed. It stays down until the user reopens it. */
  #drop(reason: string) {
    if (this.#state.phase !== "open") return;
    this.#kill("The tunnel dropped.");
    this.#set({ phase: "down", reason });
  }

  #kill(reason: string) {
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
