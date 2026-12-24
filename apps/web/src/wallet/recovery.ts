import {
  CryptoService,
  EvmAddressFieldConverter,
  EvmNoteDiscoveryService,
  NoteComputationService,
  NoteStatus,
  PoseidonHashService,
  type EventSnapshot,
  type Hex,
  type NoteEvent,
  type PendingNote,
} from "../sdk";
import { coinOf } from "./coins";
import { openPayments, type LinkSecrets } from "./linkSecrets";
import type { Network } from "./networks";

type Address = `0x${string}`;
const BATCH = 200;
export type History = Pick<EventSnapshot, "snapshotBlockNumber" | "deposits" | "transacts" | "ragequits">;
export type Keys = { viewingPrivateKey: Hex; privateNullifyingKey: Hex };

/** Money in the pool that the recovery phrase can open, found in the pool's public record. */
export type Found = {
  /** The transaction that made the note: a deposit, a withdrawal that left change, or somebody's payment. */
  hash: Hex;
  /** Change is what a private withdrawal left in the pool. A payment came through one of this wallet's links. */
  kind: "deposit" | "change" | "payment";
  note: PendingNote;
  block: Hex;
  /** When the pool recorded it, in milliseconds. */
  at: number;
};

/** What a search found, and how far the pool's record went. Nothing in it was asked about. */
export type Search = {
  found: Found[];
  /** This wallet's notes that are spent or taken back, by whichever device. A search saved by an older version lacks them. */
  gone?: Hex[];
  upTo: Hex;
  /** Tokens this phrase has money in that this app cannot handle. It is never shown as another coin. */
  unknown?: Hex[];
};

/**
 * Tries the wallet's viewing key, and every link it can have made, on every note the pool has
 * published, and keeps those it opens that are still unspent. The whole list is the same for everyone, so getting it shows nothing.
 * A note counts only if the pool's history holds it; a spent or taken-back note is left out.
 */
export async function search(
  events: NoteEvent[],
  history: History,
  keys: Keys,
  owner: Address,
  network: Pick<Network, "coins">,
  links?: LinkSecrets,
): Promise<Search> {
  const hashService = await PoseidonHashService.create();
  const cryptoService = new CryptoService();
  const notes = new NoteComputationService({ hashService, cryptoService });
  const fields = new EvmAddressFieldConverter();
  const scanner = new EvmNoteDiscoveryService({ cryptoService, hashService, noteComputationService: notes, addressFieldConverter: fields });

  const made = new Map<bigint, { hash: Hex; block: Hex; at: string; kind: Found["kind"] }>();
  // A row the history could not fill in is left out: its note is then not shown, never shown wrong.
  for (const { outputCommitment, txHash, blockNumber, blockTimestamp } of history.deposits) {
    if (!txHash || !blockNumber || !blockTimestamp) continue;
    made.set(BigInt(outputCommitment), { hash: txHash, block: blockNumber, at: blockTimestamp, kind: "deposit" });
  }
  for (const { outputCommitments, txHash, blockNumber, blockTimestamp } of history.transacts) {
    if (!txHash || !blockNumber || !blockTimestamp) continue;
    for (const output of outputCommitments) made.set(BigInt(output), { hash: txHash, block: blockNumber, at: blockTimestamp, kind: "change" });
  }
  const spentNullifiers = new Set(history.transacts.flatMap(({ nullifierHashes }) => nullifierHashes.map(BigInt)));
  const takenBack = new Set(history.ragequits.map(({ commitment }) => BigInt(commitment)));

  const owned = fields.toField(owner);
  const found: Found[] = [];
  const seen = new Set<bigint>();
  const unknown = new Set<Hex>();
  const gone: Hex[] = [];
  const isSpent = (commitment: Hex) =>
    takenBack.has(BigInt(commitment)) || spentNullifiers.has(BigInt(notes.computeNullifier(keys.privateNullifyingKey, commitment)));
  const discoveries = [];
  // Every note is tried in turn, which takes seconds; in small batches the page keeps responding.
  for (let start = 0; start < events.length; start += BATCH) {
    discoveries.push(...scanner.scanCatchAll(events.slice(start, start + BATCH), keys.viewingPrivateKey, owner));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  for (const discovered of discoveries) {
    const commitment = BigInt(discovered.commitment);
    const where = made.get(commitment);
    if (!where || seen.has(commitment)) continue;
    seen.add(commitment);
    if (isSpent(discovered.commitment)) {
      gone.push(discovered.commitment);
      continue;
    }
    const noteAddressHash = notes.computeNoteAddressHash(owned, discovered.noteSecret);
    const { value, tokenId: token, label } = discovered;
    if (BigInt(notes.computeFullCommitment({ noteAddressHash, value, tokenId: token, label })) !== commitment) continue;
    const coin = coinOf(network, token);
    if (!coin) {
      unknown.add(`0x${BigInt(token).toString(16).padStart(40, "0")}`);
      continue;
    }
    found.push({
      hash: where.hash,
      kind: where.kind,
      block: where.block,
      at: Date.parse(where.at),
      note: {
        noteAddressHash,
        commitment: discovered.commitment,
        // Written as Cutout writes its own notes, without padding.
        value: `0x${BigInt(value).toString(16)}`,
        tokenId: coin.tokenId,
        label,
        status: NoteStatus.PENDING,
        ownerAddress: owner,
        noteSecret: discovered.noteSecret,
        isOwned: true,
      },
    });
  }
  for (const { note } of links ? openPayments(events, links, links.used(events), network) : []) {
    const commitment = BigInt(note.commitment);
    const where = made.get(commitment);
    if (!where || seen.has(commitment)) continue;
    seen.add(commitment);
    if (isSpent(note.commitment)) gone.push(note.commitment);
    else found.push({ hash: where.hash, kind: "payment", block: where.block, at: Date.parse(where.at), note });
  }
  return { found: found.sort((a, b) => a.at - b.at), gone, upTo: history.snapshotBlockNumber, ...(unknown.size > 0 && { unknown: [...unknown] }) };
}

export type RecoverySources = {
  /** False when the tunnel is not open. */
  reachable(): boolean;
  /** Every note the pool published up to the history's last block; `progress` counts the parts. */
  notes(history: History, progress: (done: number, of: number) => void): Promise<NoteEvent[]>;
  history(): Promise<History>;
  keys(): Promise<Keys>;
  links(): Promise<LinkSecrets>;
  owner: Address;
  network: Pick<Network, "coins">;
};
export type RecoveryJournal = { read(): Promise<Search | null>; write(search: Search): Promise<void> };

export type RecoveryStep = "notes" | "history" | "scanning";
export type RecoveryProblem = "unreachable" | "unsaved";
export type RecoveryState = {
  loaded: boolean;
  working: { step: RecoveryStep; startedAt: number; parts?: { done: number; of: number } } | undefined;
  problem: RecoveryProblem | undefined;
  /** The last search, kept sealed on this device. */
  last: Search | undefined;
};

/** Finds this phrase's money in the pool, on this device, from public lists only. */
export class Recovery {
  #state: RecoveryState = { loaded: false, working: undefined, problem: undefined, last: undefined };
  readonly #listeners = new Set<() => void>();
  readonly #sources: RecoverySources;
  readonly #journal: RecoveryJournal;

  constructor(sources: RecoverySources, journal: RecoveryJournal) {
    this.#sources = sources;
    this.#journal = journal;
  }

  get state(): RecoveryState {
    return this.#state;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  async load(): Promise<void> {
    if (this.#state.loaded) return;
    const last = await this.#journal.read().catch(() => null);
    this.#set({ loaded: true, last: last ?? undefined });
  }

  async find(): Promise<void> {
    if (this.#state.working) return;
    this.#set({ problem: undefined });
    const startedAt = Date.now();
    const step = (name: RecoveryStep) => {
      this.#set({ working: { step: name, startedAt } });
    };
    try {
      if (!this.#sources.reachable()) throw new Error("The tunnel is closed");
      step("history");
      const history = await this.#sources.history();
      step("notes");
      const events = await this.#sources.notes(history, (done, of) => {
        this.#set({ working: { step: "notes", startedAt, parts: { done, of } } });
      });
      step("scanning");
      const { owner, network } = this.#sources;
      const result = await search(events, history, await this.#sources.keys(), owner, network, await this.#sources.links());
      this.#set({ last: result });
      try {
        await this.#journal.write(result);
      } catch {
        this.#set({ problem: "unsaved" });
      }
    } catch {
      this.#set({ problem: "unreachable" });
    } finally {
      this.#set({ working: undefined });
    }
  }

  #set(change: Partial<RecoveryState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}
