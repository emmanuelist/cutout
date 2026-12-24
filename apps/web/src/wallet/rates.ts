import type { Hex } from "viem";
import type { Coin } from "./networks";

/** `rate` is what 10^18 units in the pool are worth in the coin, and `readAt` when the chain said so. */
export type Rate = { rate: bigint; readAt: number };
export type RatesSaved = Record<Hex, { rate: Hex; readAt: number }>;
export type RatesJournal = { read(): Promise<RatesSaved | null | undefined>; write(saved: RatesSaved): Promise<void> };

/**
 * What the shares in the pool are worth, as this device last read it. Kept, so that amounts can still be
 * shown while the tunnel is closed. It only grows, slowly, so an older one errs on the low side.
 */
export class Rates {
  #state: ReadonlyMap<Hex, Rate> = new Map();
  readonly #listeners = new Set<() => void>();
  readonly #journal: RatesJournal;

  constructor(journal: RatesJournal) {
    this.#journal = journal;
  }

  get state(): ReadonlyMap<Hex, Rate> {
    return this.#state;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  of({ tokenId }: Coin): bigint | undefined {
    return this.#state.get(tokenId)?.rate;
  }

  async load(): Promise<void> {
    const saved = (await this.#journal.read().catch(() => undefined)) ?? {};
    const kept = Object.entries(saved).map(([tokenId, { rate, readAt }]) => [tokenId as Hex, { rate: BigInt(rate), readAt }] as const);
    this.#set(new Map([...kept, ...this.#state]));
  }

  learn(tokenId: Hex, rate: bigint): void {
    this.#set(new Map(this.#state).set(tokenId, { rate, readAt: Date.now() }));
    const all = [...this.#state].map(([id, one]) => [id, { ...one, rate: `0x${one.rate.toString(16)}` }] as const);
    // It is read again at every step that needs it, so losing the copy only costs the display.
    this.#journal.write(Object.fromEntries(all)).catch(() => undefined);
  }

  #set(state: ReadonlyMap<Hex, Rate>) {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}
