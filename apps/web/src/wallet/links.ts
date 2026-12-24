import type { Hex } from "viem";
import type { NoteEvent, PendingNote } from "../sdk";
import { openPayments, unusedIndex, type LinkSecrets } from "./linkSecrets";
import { NATIVE, NETWORKS, type Network } from "./networks";
import type { PaymentLink } from "./paymentLink";

/** One link this wallet made. Its secrets come from the phrase and its number, so they are not kept. */
export type MadeLink = {
  index: number;
  /** The coin it asks for. Unset for the chain's own, as in every link made before there was a choice. */
  tokenId?: Hex;
  amount: Hex;
  createdAt: number;
  /** In seconds. */
  expiresAt: number;
};
/** Money that arrived through a link, in a note only this wallet can spend. */
export type Received = { index: number; hash: Hex; block: Hex; note: PendingNote };
export type LinksSaved = {
  made: MadeLink[];
  received: Received[];
  /** The newest block up to which every link made so far has been looked for, and when. */
  upTo?: Hex;
  checkedAt?: number;
};

/** The pool's public record of some blocks: what senders wrote, and which notes the pool really holds. */
export type Published = { events: NoteEvent[]; recorded: ReadonlyMap<bigint, { hash: Hex; block: Hex }> };
export type LinkSources = {
  reachable(): boolean;
  secrets(): Promise<LinkSecrets>;
  /** The newest blocks, the same number for everybody. `since` is when the first of them was made. */
  recent(): Promise<Published & { from: bigint; upTo: bigint; since: number }>;
  /** Everything the pool ever published. `progress` counts the parts. */
  all(progress: (done: number, of: number) => void): Promise<Published & { upTo: bigint }>;
};
export type LinksJournal = { read(): Promise<LinksSaved | null>; write(saved: LinksSaved): Promise<void> };

export type LinksProblem = "unreachable" | "unsaved" | "too-many";
export type LinksState = {
  loaded: boolean;
  working: { step: "recent" | "all"; startedAt: number; parts?: { done: number; of: number } } | undefined;
  problem: LinksProblem | undefined;
  made: readonly MadeLink[];
  received: readonly Received[];
  /** The latest money found since this page opened. Undefined while there is only what was known before. */
  arrived: Received | undefined;
  /** When every link was last looked for, with no block left out. */
  checkedAt: number | undefined;
  /** A link is older than the newest blocks, and what came before them was not read yet. */
  behind: boolean;
};

const LASTS_S = 7 * 86_400;
// For a device clock that runs ahead of the chain's.
const MARGIN_MS = 600_000;

/** Makes links to be paid through, and finds what was paid to them in the pool's public record, on this device. */
export class Links {
  #state: LinksState = { loaded: false, working: undefined, problem: undefined, made: [], received: [], arrived: undefined, checkedAt: undefined, behind: false };
  #upTo: bigint | undefined;
  #loading: Promise<void> | undefined;
  readonly #listeners = new Set<() => void>();
  readonly #network: Network["key"];
  readonly #sources: LinkSources;
  readonly #journal: LinksJournal;
  readonly #now: () => number;

  constructor(network: Network["key"], sources: LinkSources, journal: LinksJournal, now: () => number = Date.now) {
    this.#network = network;
    this.#sources = sources;
    this.#journal = journal;
    this.#now = now;
  }

  get state(): LinksState {
    return this.#state;
  }

  /** Links that may still be paid: neither paid, nor looked for after they ran out. */
  get waiting(): MadeLink[] {
    const { made, received, checkedAt = 0 } = this.#state;
    return made.filter(({ index, expiresAt }) => !received.some((one) => one.index === index) && checkedAt <= expiresAt * 1000 + MARGIN_MS);
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Reads this device's own records, once. */
  load(): Promise<void> {
    this.#loading ??= this.#read().catch((error: unknown) => {
      this.#loading = undefined;
      throw error;
    });
    return this.#loading;
  }

  async #read() {
    const saved = await this.#sync();
    this.#upTo = saved?.upTo ? BigInt(saved.upTo) : undefined;
    this.#set({ loaded: true, checkedAt: saved?.checkedAt });
  }

  /** Takes in what another tab saved since. Nothing that any tab kept is dropped. */
  async #sync(): Promise<LinksSaved | null> {
    const saved = await this.#journal.read();
    if (!saved) return null;
    const { made, received } = this.#state;
    const links = new Set(made.map(({ index }) => index));
    const notes = new Set(received.map(({ note }) => BigInt(note.commitment)));
    this.#set({
      made: [...made, ...saved.made.filter(({ index }) => !links.has(index))].sort((a, b) => a.createdAt - b.createdAt),
      received: [...received, ...saved.received.filter(({ note }) => !notes.has(BigInt(note.commitment)))],
    });
    return saved;
  }

  /** Undefined when it could not be kept, because money paid to a forgotten link would be hard to find. */
  async make(amount: bigint, tokenId: Hex): Promise<PaymentLink | undefined> {
    this.#set({ problem: undefined });
    let before = this.#state.made;
    try {
      await this.load();
      await this.#sync();
      before = this.#state.made;
      const now = this.#now();
      const index = unusedIndex(this.#state.made.map((one) => one.index), now);
      if (index === undefined) {
        this.#set({ problem: "too-many" });
        return undefined;
      }
      const link: MadeLink = { index, ...(tokenId !== NATIVE && { tokenId }), amount: hex(amount), createdAt: now, expiresAt: Math.floor(now / 1000) + LASTS_S };
      this.#set({ made: [...this.#state.made, link] });
      await this.#save();
      return await this.linkOf(index);
    } catch {
      this.#set({ problem: "unsaved", made: before });
      return undefined;
    }
  }

  /** The link with this number, as it was first shown. */
  async linkOf(index: number): Promise<PaymentLink | undefined> {
    const made = this.#state.made.find((one) => one.index === index);
    if (!made) return undefined;
    const { paymentId, noteAddressHash, paymentPubKey } = (await this.#sources.secrets()).at(index);
    const { amount, tokenId = NATIVE, expiresAt } = made;
    return { network: this.#network, tokenId, amount: BigInt(amount), paymentId, noteAddressHash, paymentPubKey, expiresAt };
  }

  /** Whether this phrase made the link, on this device or another. */
  async isOurs({ paymentId }: PaymentLink): Promise<boolean> {
    return (await this.#sources.secrets()).made(paymentId, this.#now());
  }

  /** Reads the pool's newest blocks. `whole` also downloads its whole list, if a link is older than they are. */
  async check(whole = false): Promise<void> {
    if (this.#state.working) return;
    const startedAt = Date.now();
    try {
      await this.load();
      await this.#sync();
      if (this.#state.made.length === 0) return;
      if (!this.#sources.reachable()) throw new Error("The tunnel is closed");
      this.#set({ working: { step: "recent", startedAt } });
      const recent = await this.#sources.recent();
      await this.#keep(recent);
      const joined = this.#upTo !== undefined && this.#upTo + 1n >= recent.from;
      let behind = !joined && this.waiting.some(({ createdAt }) => createdAt - MARGIN_MS < recent.since);
      if (behind && whole) {
        this.#set({ working: { step: "all", startedAt } });
        const all = await this.#sources.all((done, of) => {
          this.#set({ working: { step: "all", startedAt, parts: { done, of } } });
        });
        await this.#keep(all);
        // Between the two, some blocks may be in neither. Then the list is read again next time.
        behind = all.upTo + 1n < recent.from;
      }
      if (!behind) {
        this.#upTo = recent.upTo;
        this.#set({ checkedAt: this.#now() });
      }
      this.#set({ behind, problem: undefined });
      await this.#save().catch(() => {
        this.#set({ problem: "unsaved" });
      });
    } catch {
      this.#set({ problem: "unreachable" });
    } finally {
      this.#set({ working: undefined });
    }
  }

  /** Anyone can publish any text beside a payment, so a note counts only if the pool recorded that very note there. */
  async #keep({ events, recorded }: Published) {
    const secrets = await this.#sources.secrets();
    const known = new Set(this.#state.received.map(({ note }) => BigInt(note.commitment)));
    const fresh: Received[] = [];
    for (const { index, note, txHash } of openPayments(events, secrets, this.#state.made.map((one) => one.index), NETWORKS[this.#network])) {
      const commitment = BigInt(note.commitment);
      const where = recorded.get(commitment);
      if (!where || where.hash.toLowerCase() !== txHash.toLowerCase() || known.has(commitment)) continue;
      known.add(commitment);
      fresh.push({ index, hash: where.hash, block: where.block, note });
    }
    if (fresh.length === 0) return;
    this.#set({ received: [...this.#state.received, ...fresh], arrived: fresh.at(-1) });
    await this.#save();
  }

  async #save(): Promise<void> {
    await this.#sync();
    const { made, received, checkedAt } = this.#state;
    await this.#journal.write({
      made: [...made],
      received: [...received],
      ...(this.#upTo !== undefined && { upTo: hex(this.#upTo) }),
      ...(checkedAt !== undefined && { checkedAt }),
    });
  }

  #set(change: Partial<LinksState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

const hex = (value: bigint): Hex => `0x${value.toString(16)}`;
