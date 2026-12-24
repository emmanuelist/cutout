import type { Hex } from "viem";
import type { PendingNote } from "../sdk";

/** 0xbow's list of every approved deposit, whose root we computed and the chain confirmed. */
export type ApprovedList = { root: bigint; labels: ReadonlySet<bigint>; inOrder: readonly bigint[] };

export type ApprovalSources = {
  /** The root the pool's contracts accept withdrawals against. */
  chainRoot(): Promise<bigint>;
  /** The whole list. Asking about one deposit would tell the service which one is ours. */
  download(): Promise<bigint[]>;
  computeRoot(labels: bigint[]): Promise<bigint>;
  labelOf(note: PendingNote): Promise<bigint>;
};

export type ApprovalFailure =
  /** The chain or the approval service did not answer. */
  | "unreachable"
  /** The list arrived, but is not the one the chain knows. */
  | "refused";

export type Deposited = { hash: Hex; note: PendingNote };

export type ApprovalsState = {
  checking: { startedAt: number } | undefined;
  failure: ApprovalFailure | undefined;
  /** Deposits looked up on a confirmed list. One that is missing here has no answer yet. */
  answers: ReadonlyMap<Hex, { approved: boolean; checkedAt: number }>;
};

/**
 * Finds out which deposits 0xbow has approved. Absence from a confirmed list means "not approved
 * yet" and nothing more: the list does not say whether a deposit was turned down.
 */
export class Approvals {
  #state: ApprovalsState = { checking: undefined, failure: undefined, answers: new Map() };
  #list: ApprovedList | undefined;
  /** What was asked for last, which can be more than when the running check began. */
  #wanted: readonly Deposited[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #sources: ApprovalSources;

  constructor(sources: ApprovalSources) {
    this.#sources = sources;
  }

  get state(): ApprovalsState {
    return this.#state;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Looks every deposit up. Downloads the list again only if the chain's root has moved. */
  async check(deposits: readonly Deposited[]): Promise<void> {
    this.#wanted = deposits;
    if (this.#state.checking || deposits.length === 0) return;
    this.#set({ checking: { startedAt: Date.now() } });
    try {
      const list = await this.confirmedList();
      const answers = new Map(this.#state.answers);
      for (const { hash, note } of this.#wanted) {
        const approved = list.labels.has(await this.#sources.labelOf(note));
        answers.set(hash, { approved, checkedAt: Date.now() });
      }
      this.#set({ answers, failure: undefined, checking: undefined });
    } catch (error) {
      this.#set({ failure: error instanceof NotConfirmed ? "refused" : "unreachable", checking: undefined });
    }
  }

  /** The list the pool accepts withdrawals against right now. Throws NotConfirmed if the chain has another. */
  async confirmedList(): Promise<ApprovedList> {
    const from = this.#sources;
    if (this.#list && this.#list.root === (await from.chainRoot())) return this.#list;
    const labels = await from.download();
    const root = await from.computeRoot(labels);
    // Read after the download: the list may have moved on while it was on its way.
    if (root !== (await from.chainRoot())) throw new NotConfirmed();
    this.#list = { root, labels: new Set(labels), inOrder: labels };
    return this.#list;
  }

  labelOf(note: PendingNote): Promise<bigint> {
    return this.#sources.labelOf(note);
  }

  #set(change: Partial<ApprovalsState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

export class NotConfirmed extends Error {
  override name = "NotConfirmed";
}

const SLICE_MS = 12;

/**
 * The root of the approved list's tree, as the SDK's MerkleService computes it: pairs are hashed
 * level by level, and one left over moves up unchanged. Done in short slices, because 9,000
 * hashes in one go would freeze the page for seconds on a phone.
 */
export async function rootInSlices(
  leaves: readonly bigint[],
  hash: (left: bigint, right: bigint) => bigint,
): Promise<bigint> {
  let level = leaves;
  let sliceEnds = performance.now() + SLICE_MS;
  while (level.length > 1) {
    const above: bigint[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i] ?? 0n;
      const right = level[i + 1];
      above.push(right === undefined ? left : hash(left, right));
      if (performance.now() > sliceEnds) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        sliceEnds = performance.now() + SLICE_MS;
      }
    }
    level = above;
  }
  const [root] = level;
  if (root === undefined) throw new Error("The list is empty");
  return root;
}
