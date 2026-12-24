import type { Hex } from "viem";
import type { PendingNote } from "../sdk";
import { NATIVE, type Coin } from "./networks";

/** "allow" lets a contract take exactly what the next step needs, and "unwrap" turns shares back into their coin. */
export type Purpose = "keys" | "viewing-key" | "allow" | "deposit" | "take-back" | "unwrap" | "send";
export type Task = "deposit" | "take-back" | "unwrap" | "send" | "register";
export type Limit = { gas: bigint; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint };
/** With a limit, it is signed for exactly that fee, the one the user agreed to, or not at all. */
export type Call = { to: Hex; data: Hex; value: bigint; limit?: Limit };
/** A plain payment from the wallet's own address, worked out but not signed. */
export type SendOffer = {
  call: Call;
  to: Hex;
  amount: bigint;
  tokenId: Hex;
  /** Always in the chain's own coin. */
  maxFee: bigint;
  /** What the address keeps of this coin if the whole fee is used. */
  leaves: bigint;
  /** The recipient is a contract or a smart account, not a plain address. */
  runsCode: boolean;
};
export type Signed = { raw: Hex; hash: Hex; nonce: number };

/** One transaction we signed. Saved before it is sent, so a lost answer never loses a deposit. */
export type SentTransaction = Signed & {
  purpose: Purpose;
  sentAt: number;
  /** The note's secrets, for a deposit. Saved sealed. */
  note?: PendingNote;
  /** The deposit that this one takes back out of the pool. */
  takesBack?: Hex;
  /** The note it takes, when part of the deposit was withdrawn before. */
  takes?: Hex;
  /** The deposit taken back before, whose shares this one turns into their coin. */
  unwraps?: Hex;
  /** The coin it is about, when that is not the chain's own. A deposit's note says its own. */
  tokenId?: Hex;
  /**
   * What a payment sends, and where. A plain one is the chain's own coin to an address that runs no code,
   * so nothing can turn it down. Any other coin has its token here.
   */
  sends?: { to: Hex; value: Hex; plain?: true; tokenId?: Hex };
  /**
   * Unset until the chain has settled it. "replaced" means another transaction took its place, and "unread"
   * that it is in a block, but nothing can tell any more whether it went through.
   */
  outcome?: "succeeded" | "reverted" | "replaced" | "unread";
  /** The chain's receipt as this device read it. Servers keep them for an hour or so, so it is read once. */
  receipt?: string;
};

/** What the chain's receipt said. */
export type Receipt = {
  succeeded: boolean;
  block: bigint;
  /** Missing when the receipt was no longer kept, and the rest is known from elsewhere. */
  fee?: bigint;
  /** What the pool itself recorded, if it recorded a deposit. `paid` is the coin it took, when the pool holds shares. */
  deposited?: { value: bigint; commitment: bigint; paid?: bigint };
  /** What the pool recorded as paid back to the depositor, if anything. */
  returned?: { value: bigint; commitment: bigint; to: Hex };
  /** A payment that called no pool contract, as the chain holds it. Any coin but the chain's own has its token here. */
  paid?: { value: bigint; to: Hex; tokenId?: Hex };
};

/** JSON holds no bigints, so a saved receipt has them as digits with an n. */
const packed = (receipt: Receipt) => JSON.stringify(receipt, (_, value: unknown) => (typeof value === "bigint" ? `${String(value)}n` : value));
const unpacked = (saved: string) =>
  JSON.parse(saved, (_, value: unknown) => (typeof value === "string" && /^\d+n$/.test(value) ? BigInt(value.slice(0, -1)) : value)) as Receipt;

/** What this address has of a coin that the pool holds as shares. */
export type TokenFacts = {
  tokenId: Hex;
  balance: bigint;
  /** The least the pool takes, in the coin itself. Unset while it takes no more of this one. */
  minimum?: bigint;
  /** Shares taken out of the pool and not turned into the coin yet. */
  loose: bigint;
};
export type AccountFacts = {
  /** Of the chain's own coin. */
  balance: bigint;
  minimum: bigint;
  tokens: readonly TokenFacts[];
  maxFeePerGas: bigint;
  block: bigint;
  readAt: number;
};

/** The chain, as the deposit needs it. */
export type DepositChain = {
  /** False when the tunnel is not open, so there is no point in waiting for an answer. */
  reachable(): boolean;
  readAccount(): Promise<Omit<AccountFacts, "readAt">>;
  /** Signs for the account's next place in the queue, or `nonceFloor` if a slow node lags behind it. */
  sign(call: Call, nonceFloor: number): Promise<Signed>;
  /** Resolves once a node has taken it. Throws Refused if a node turned it down. */
  broadcast(raw: Hex): Promise<void>;
  /** Its servers keep receipts for about 10,000 blocks. After that this throws or finds nothing. */
  receipt(hash: Hex): Promise<Receipt | undefined>;
  /** The block a transaction is in, known long after its receipt is gone. Undefined if the chain does not have it. */
  minedIn(hash: Hex): Promise<bigint | undefined>;
  /** What the pool's public record says a transaction did. Throws while the record does not reach that block. */
  poolRecord(hash: Hex, block: bigint): Promise<Omit<Receipt, "block" | "fee">>;
  /** How many of the account's transactions are in a block. */
  settledNonce(): Promise<number>;
  /** Registration steps still missing onchain. */
  prepareKeys(): Promise<{ purpose: Purpose; call: Call }[]>;
  /** What must be allowed before the router can take this much, if anything. */
  prepareAllowance(value: bigint, tokenId: Hex): Promise<Call | undefined>;
  prepareDeposit(value: bigint, tokenId: Hex): Promise<{ call: Call; note: PendingNote }>;
  prepareTakeBack(note: PendingNote, deposit: Hex, onProving: () => void): Promise<Call>;
  /** What turns every share at this address into its coin. Nothing when there are none. */
  prepareUnwrap(tokenId: Hex): Promise<{ purpose: Purpose; call: Call }[]>;
  /** Throws Refused if the balance cannot cover it, or the recipient would not take it. */
  priceSend(to: Hex, amount: bigint | "all", tokenId: Hex): Promise<SendOffer>;
};

export type Journal = {
  read(): Promise<SentTransaction[]>;
  write(transactions: SentTransaction[]): Promise<void>;
};

/** A node read the transaction and would not take it, so it is not going to be mined. */
export class Refused extends Error {
  override name = "Refused";
  readonly lacksFunds: boolean;
  constructor(message: string, lacksFunds: boolean) {
    super(message);
    this.lacksFunds = lacksFunds;
  }
}
export class ProofFailed extends Error {
  override name = "ProofFailed";
}
/** The pool's list of keys could not be confirmed onchain, so no proof was made from it. */
export class ListUnconfirmed extends Error {
  override name = "ListUnconfirmed";
}

/** The network now asks for more than the user agreed to, so nothing was signed. */
export class FeeRose extends Error {
  override name = "FeeRose";
}

export type Step = "checking" | "pricing" | Purpose | "key-list" | "proving" | "confirming" | "pool-record";
export type Problem =
  /** Nothing was signed. */
  | "unreachable"
  | "proof"
  | "list-unconfirmed"
  | "lacks-funds"
  | "refused"
  | "fee-rose"
  | "reverted"
  | "replaced"
  /** It was sent, or may have been, and there is no receipt yet. */
  | "unconfirmed"
  /** The receipt is there, but does not record our deposit. */
  | "mismatch"
  /** It is in a block, and nothing can tell any more whether it went through. */
  | "unread"
  | "other-tab"
  /** This device would not save the record, so nothing was sent. */
  | "unsaved";

export type DepositsState = {
  loaded: boolean;
  account: AccountFacts | undefined;
  accountFailed: boolean;
  receiptsFailed: boolean;
  reading: boolean;
  working: { step: Step; startedAt: number } | undefined;
  problem: Problem | undefined;
  /** What the work, or the problem, is about. */
  task: Task;
  /** A payment the user is looking at. Nothing is signed until they confirm it. */
  offer: SendOffer | undefined;
  transactions: readonly SentTransaction[];
  receipts: ReadonlyMap<Hex, Receipt>;
};

// Gas used by the same calls on Sepolia (E-002, E-015), plus a fifth or more. Only for telling the
// user what to keep back; each transaction is estimated again before it is signed.
const KEYS_GAS = 873_000n;
const DEPOSIT_GAS = 1_050_000n;
const TAKE_BACK_GAS = 1_050_000n;
// The same for a coin the pool holds as shares, on a copy of BNB Chain (E-031): one step to allow the
// router and a dearer deposit, then two more to turn the shares back.
const SHARES_DEPOSIT_GAS = 60_000n + 1_330_000n;
const UNWRAP_GAS = 60_000n + 345_000n;

// Right after a take-back, a node that is a block behind does not have the shares yet.
const ASKS_FOR_SHARES = 4;

/** The most the network fees should come to, with enough left to take the deposit back again. */
export const feeReserve = ({ maxFeePerGas }: Pick<AccountFacts, "maxFeePerGas">, keysDone: boolean, tokenId: Hex) =>
  maxFeePerGas * ((tokenId === NATIVE ? DEPOSIT_GAS : SHARES_DEPOSIT_GAS + UNWRAP_GAS) + TAKE_BACK_GAS + (keysDone ? 0n : KEYS_GAS));

/** How this address stands for a deposit of one coin. */
export type Room = {
  /** The least the pool takes. Unset while it takes no more of this coin. */
  least?: bigint;
  /** The most that can go in. For the chain's own coin, that is what the network fees leave. */
  most: bigint;
  /** What to keep back for the network fees. */
  fees: bigint;
  /** How much of this coin still has to arrive, and how much for the fees when they are paid in another one. */
  missing: bigint;
  missingFees: bigint;
  ready: boolean;
};
/** `wanted` is what the deposit is meant to pay, when that is known. The pool's own least still counts. */
export function roomFor(account: AccountFacts, { tokenId, vault }: Pick<Coin, "tokenId" | "vault">, keysDone: boolean, wanted = 0n): Room {
  const fees = feeReserve(account, keysDone, tokenId);
  const less = (all: bigint, part: bigint) => (all > part ? all - part : 0n);
  const goal = (least: bigint) => (wanted > least ? wanted : least);
  if (!vault) {
    const { minimum: least, balance } = account;
    const missing = less(goal(least) + fees, balance);
    return { least, most: less(balance, fees), fees, missing, missingFees: 0n, ready: missing === 0n };
  }
  const { minimum: least, balance: most = 0n } = account.tokens.find((token) => token.tokenId === tokenId) ?? {};
  const missingFees = less(fees, account.balance);
  if (least === undefined) return { most, fees, missing: 0n, missingFees, ready: false };
  const missing = less(goal(least), most);
  return { least, most, fees, missing, missingFees, ready: missing === 0n && missingFees === 0n };
}

class Stop extends Error {
  readonly problem: Problem;
  constructor(problem: Problem, cause?: unknown) {
    super(problem, { cause });
    this.problem = problem;
  }
}

type Options = { pollMs?: number; receiptMs?: number; exclusive?: <T>(work: () => Promise<T>) => Promise<T | undefined> };

/** Makes deposits and keeps the record of them. A deposit counts only once its receipt says so. */
export class Deposits {
  #state: DepositsState = {
    loaded: false,
    account: undefined,
    accountFailed: false,
    receiptsFailed: false,
    reading: false,
    working: undefined,
    problem: undefined,
    task: "deposit",
    offer: undefined,
    transactions: [],
    receipts: new Map(),
  };
  readonly #listeners = new Set<() => void>();
  readonly #chain: DepositChain;
  readonly #journal: Journal;
  readonly #pollMs: number;
  readonly #receiptMs: number;
  readonly #exclusive: <T>(work: () => Promise<T>) => Promise<T | undefined>;

  constructor(chain: DepositChain, journal: Journal, options: Options = {}) {
    this.#chain = chain;
    this.#journal = journal;
    this.#pollMs = options.pollMs ?? 4_000;
    this.#receiptMs = options.receiptMs ?? 180_000;
    this.#exclusive = options.exclusive ?? oneTabAtATime;
  }

  get state(): DepositsState {
    return this.#state;
  }

  /** A transaction that was sent and has no receipt yet. Nothing new is sent until it is settled. */
  get open(): SentTransaction | undefined {
    return this.#state.transactions.find((tx) => tx.outcome === undefined);
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Reads this device's own records. Needs no tunnel. */
  async load(): Promise<void> {
    if (!this.#state.loaded) await this.#load().catch(() => undefined);
  }

  /** Reads the account, and every receipt we do not have yet. Sends nothing to be mined. */
  async refresh(): Promise<void> {
    if (this.#state.reading || this.#state.working) return;
    this.#set({ reading: true, accountFailed: false, receiptsFailed: false });
    try {
      await this.#load();
      await Promise.all([this.#readAccount(), this.#readReceipts()]);
    } catch {
      this.#set({ accountFailed: true });
    } finally {
      this.#set({ reading: false });
    }
  }

  /** Registers the wallet's pool keys if they are missing, then deposits. */
  deposit(value: bigint, tokenId: Hex): Promise<void> {
    return this.#run("deposit", async () => {
      const unsettled = this.open;
      await this.#settleOpen();
      // The one we were waiting for moved money itself. Moving more is the user's call.
      if (unsettled && movesMoney(unsettled)) return;
      await this.#registerKeys();
      const allowance = await before(this.#chain.prepareAllowance(value, tokenId));
      if (allowance) await this.#send("allow", allowance, { tokenId });
      this.#step("proving");
      const { call, note } = await before(this.#chain.prepareDeposit(value, tokenId));
      await this.#send("deposit", call, { note });
    });
  }

  /** Registers the wallet's pool keys and nothing else, for money that arrived without a deposit. */
  register(): Promise<void> {
    return this.#run("register", async () => {
      await this.#settleOpen();
      await this.#registerKeys();
    });
  }

  /**
   * Takes a deposit, or what is left of it, out in public to this wallet's own address, approved or not.
   * `found` is its note when this device did not make the deposit: it was found with the phrase, or paid to a link.
   */
  takeBack(deposit: Hex, left?: PendingNote, found?: PendingNote): Promise<void> {
    return this.#run("take-back", async () => {
      const unsettled = this.open;
      await this.#settleOpen();
      if (unsettled && movesMoney(unsettled)) return;
      const { transactions } = this.#state;
      const madeHere = transactions.find(({ hash, outcome }) => hash === deposit && outcome === "succeeded")?.note;
      const note = left ?? madeHere ?? found;
      if (!(madeHere ?? found) || !note || transactions.some((tx) => tx.takesBack === deposit && tx.outcome === "succeeded")) return;
      // The pool pays out only to a key it knows. A wallet that was paid inside the pool may not have one yet.
      if (!madeHere) await this.#registerKeys();
      this.#step("key-list");
      const call = await before(
        this.#chain.prepareTakeBack(note, deposit, () => {
          this.#step("proving");
        }),
      );
      const { commitment, tokenId } = note;
      await this.#send("take-back", call, { takesBack: deposit, takes: commitment, ...(tokenId !== NATIVE && { tokenId }) });
      if (tokenId !== NATIVE) await this.#unwrap(tokenId, deposit, ASKS_FOR_SHARES);
    });
  }

  /** Finishes taking deposits back: turns the shares that are still at this address into their coin. */
  unwrap(tokenId: Hex): Promise<void> {
    return this.#run("unwrap", async () => {
      await this.#settleOpen();
      const { transactions } = this.#state;
      const done = new Set(transactions.flatMap(({ unwraps, outcome }) => (unwraps && outcome === "succeeded" ? [unwraps] : [])));
      const last = transactions.findLast((tx) => tx.tokenId === tokenId && tx.takesBack && !done.has(tx.takesBack) && tx.outcome === "succeeded");
      await this.#unwrap(tokenId, last?.takesBack);
    });
  }

  /** Works out a payment from the wallet's own address. Signs nothing. */
  priceSend(to: Hex, amount: bigint | "all", tokenId: Hex): Promise<void> {
    return this.#run("send", async () => {
      const unsettled = this.open;
      await this.#settleOpen();
      if (unsettled && movesMoney(unsettled)) return;
      this.#step("pricing");
      this.#set({ offer: await before(this.#chain.priceSend(to, amount, tokenId)) });
    });
  }

  /** Sends the payment on offer, exactly as it was shown. */
  send(): Promise<void> {
    const { offer } = this.#state;
    if (!offer) return Promise.resolve();
    return this.#run("send", async () => {
      const unsettled = this.open;
      await this.#settleOpen();
      if (unsettled && movesMoney(unsettled)) return;
      const { call, to, amount, tokenId, runsCode } = offer;
      const how = tokenId !== NATIVE ? { tokenId } : runsCode ? {} : { plain: true as const };
      await this.#send("send", call, { sends: { to, value: `0x${amount.toString(16)}`, ...how } });
    }).then(() => {
      // Nothing was signed, so the same payment can be tried again.
      if (this.#state.problem === "unreachable" || this.#state.problem === "other-tab") this.#set({ offer });
    });
  }

  /** Puts away the payment on offer, or the last problem. Nothing was signed for the one, and the other was read. */
  dismiss() {
    this.#set({ offer: undefined, problem: undefined });
  }

  /** Sends an unconfirmed transaction again, byte for byte, and waits. It can only be mined once. */
  settle(): Promise<void> {
    const purpose = this.open?.purpose;
    return this.#run(purpose === "take-back" || purpose === "unwrap" || purpose === "send" ? purpose : "deposit", () => this.#settleOpen());
  }

  async #run(task: Task, work: () => Promise<void>): Promise<void> {
    if (this.#state.working) return;
    // The balance is about to change, so the old one is not shown as if it were current.
    this.#set({ task, problem: undefined, account: undefined, offer: undefined });
    this.#step("checking");
    try {
      const ran = await this.#exclusive(async () => {
        await this.#load();
        await work();
        return true;
      });
      if (!ran) throw new Stop("other-tab");
    } catch (error) {
      this.#set({ problem: error instanceof Stop ? error.problem : "unreachable" });
    } finally {
      this.#set({ working: undefined });
    }
    await this.refresh();
  }

  async #registerKeys() {
    for (const { purpose, call } of await before(this.#chain.prepareKeys())) await this.#send(purpose, call);
  }

  /** The money is out of the pool by now, so a problem from here on is about this step. */
  async #unwrap(tokenId: Hex, deposit: Hex | undefined, asks = 1) {
    this.#set({ task: "unwrap" });
    this.#step("checking");
    let steps = await before(this.#chain.prepareUnwrap(tokenId));
    for (let asked = 1; asked < asks && steps.length === 0; asked++) {
      await new Promise((resolve) => setTimeout(resolve, this.#pollMs));
      steps = await before(this.#chain.prepareUnwrap(tokenId));
    }
    for (const { purpose, call } of steps) {
      await this.#send(purpose, call, { tokenId, ...(purpose === "unwrap" && deposit && { unwraps: deposit }) });
    }
  }

  async #settleOpen() {
    const tx = this.open;
    if (!tx) return;
    this.#step("confirming");
    const known = await this.#chain.receipt(tx.hash).catch(() => undefined);
    if (!known) {
      const settled = await this.#chain.settledNonce().catch(() => undefined);
      if (settled !== undefined && settled > tx.nonce) {
        // The place is taken, perhaps by this very transaction. Without an answer, that stays open.
        const block = await this.#chain.minedIn(tx.hash).catch(() => null);
        if (block === undefined) {
          await this.#record({ ...tx, outcome: "replaced" });
          throw new Stop("replaced");
        }
        if (block !== null && !(await this.#chain.receipt(tx.hash).catch(() => undefined))) {
          await this.#recall(tx, block);
          return;
        }
      }
      await this.#broadcast(tx);
    }
    await this.#confirm(tx);
  }

  async #send(purpose: Purpose, call: Call, about: Pick<SentTransaction, "note" | "takesBack" | "takes" | "unwraps" | "tokenId" | "sends"> = {}) {
    this.#step(purpose);
    const signed = await before(this.#sign(call));
    const tx: SentTransaction = { ...signed, purpose, sentAt: Date.now(), ...about };
    try {
      await this.#record(tx);
    } catch (error) {
      this.#set({ transactions: this.#state.transactions.filter(({ hash }) => hash !== tx.hash) });
      throw new Stop("unsaved", error);
    }
    await this.#broadcast(tx);
    this.#step("confirming");
    await this.#confirm(tx);
  }

  // Nodes behind one address can be a block apart, and one that has not seen our last transaction
  // yet refuses the next. Nothing is signed until a node accepts it, so asking again is safe.
  async #sign(call: Call): Promise<Signed> {
    const ours = this.#state.transactions.filter(({ outcome }) => outcome !== "replaced");
    const floor = Math.max(0, ...ours.map(({ nonce }) => nonce + 1));
    for (let left = ours.length > 0 ? 2 : 0; ; left--) {
      try {
        return await this.#chain.sign(call, floor);
      } catch (error) {
        if (left === 0 || !(error instanceof Refused) || error.lacksFunds) throw error;
        await new Promise((resolve) => setTimeout(resolve, this.#pollMs));
      }
    }
  }

  async #broadcast(tx: SentTransaction) {
    try {
      await this.#chain.broadcast(tx.raw);
    } catch (error) {
      // No answer is not a "no": the node may have it. Only its receipt can tell, so go and look.
      if (!(error instanceof Refused)) return;
      await this.#save(this.#state.transactions.filter(({ hash }) => hash !== tx.hash));
      throw new Stop(error.lacksFunds ? "lacks-funds" : "refused", error);
    }
  }

  async #confirm(tx: SentTransaction) {
    const until = Date.now() + this.#receiptMs;
    let receipt: Receipt | undefined;
    for (;;) {
      receipt = await this.#chain.receipt(tx.hash).catch(() => undefined);
      if (receipt) break;
      if (Date.now() >= until || !this.#chain.reachable()) throw new Stop("unconfirmed");
      await new Promise((resolve) => setTimeout(resolve, this.#pollMs));
    }
    await this.#conclude(tx, receipt);
  }

  /** It is in a block whose receipt is no longer kept. What it did is still public in other places. */
  async #recall(tx: SentTransaction, block: bigint) {
    const { hash, purpose, sends, tokenId } = tx;
    if (purpose === "allow") {
      // What is allowed is read again before every deposit, so nothing depends on this one.
      await this.#record({ ...tx, outcome: "unread" });
      return;
    }
    let did: Omit<Receipt, "block" | "fee">;
    if (sends) {
      if (!sends.plain) {
        await this.#record({ ...tx, outcome: "unread" });
        throw new Stop("unread");
      }
      did = { succeeded: true, paid: { to: sends.to, value: BigInt(sends.value) } };
    } else {
      try {
        if (purpose === "keys" || purpose === "viewing-key") {
          const missing = await this.#chain.prepareKeys();
          did = { succeeded: !missing.some((one) => one.purpose === purpose) };
        } else if (purpose === "unwrap" && tokenId) {
          did = { succeeded: (await this.#chain.prepareUnwrap(tokenId)).length === 0 };
        } else {
          this.#step("pool-record");
          did = await this.#chain.poolRecord(hash, block);
        }
      } catch (error) {
        throw new Stop("unconfirmed", error);
      }
    }
    await this.#conclude(tx, { ...did, block });
  }

  async #conclude(tx: SentTransaction, receipt: Receipt) {
    await this.#keepReceipt({ ...tx, outcome: receipt.succeeded ? "succeeded" : "reverted" }, receipt);
    if (!receipt.succeeded) throw new Stop("reverted");
    if (!this.#matches(tx, receipt)) throw new Stop("mismatch");
  }

  /** Whether the chain recorded what this transaction was for. */
  #matches({ note, takesBack, takes, sends }: SentTransaction, { deposited, returned, paid }: Receipt): boolean {
    if (sends) {
      const { to, value, tokenId } = sends;
      return paid?.value === BigInt(value) && paid.to.toLowerCase() === to.toLowerCase() && paid.tokenId === tokenId;
    }
    if (note) return deposited?.commitment === BigInt(note.commitment);
    if (!takesBack) return true;
    const taken = takes ?? this.#state.transactions.find(({ hash }) => hash === takesBack)?.note?.commitment;
    return taken !== undefined && returned?.commitment === BigInt(taken);
  }

  async #load() {
    const transactions = await this.#journal.read();
    const receipts = new Map(this.#state.receipts);
    for (const { hash, receipt } of transactions) if (receipt) receipts.set(hash, unpacked(receipt));
    this.#set({ transactions, receipts, loaded: true });
  }

  async #readAccount() {
    const facts = await this.#chain.readAccount();
    this.#set({ account: { ...facts, readAt: Date.now() }, accountFailed: false });
  }

  async #readReceipts() {
    for (const tx of this.#state.transactions) {
      const { hash, outcome } = tx;
      if (this.#state.receipts.has(hash) || outcome === "replaced" || outcome === "unread" || (!movesMoney(tx) && outcome)) continue;
      try {
        // Settled before receipts were saved: what it did is known, and the chain still knows its block.
        const receipt = outcome
          ? ((await this.#chain.receipt(hash).catch(() => undefined)) ?? (await this.#remembered(tx)))
          : await this.#chain.receipt(hash);
        if (receipt) await this.#keepReceipt({ ...tx, outcome: outcome ?? (receipt.succeeded ? "succeeded" : "reverted") }, receipt);
      } catch {
        this.#set({ receiptsFailed: true });
      }
    }
  }

  /** What this device's own record says of a settled transaction, and the block the chain has it in. */
  async #remembered({ hash, note, sends, outcome }: SentTransaction): Promise<Receipt | undefined> {
    const block = await this.#chain.minedIn(hash);
    if (block === undefined) return undefined;
    if (outcome !== "succeeded") return { succeeded: false, block };
    return {
      succeeded: true,
      block,
      ...(note && { deposited: { value: BigInt(note.value), commitment: BigInt(note.commitment) } }),
      ...(sends && { paid: { to: sends.to, value: BigInt(sends.value), ...(sends.tokenId && { tokenId: sends.tokenId }) } }),
    };
  }

  #keepReceipt(tx: SentTransaction, receipt: Receipt) {
    this.#set({ receipts: new Map(this.#state.receipts).set(tx.hash, receipt) });
    return this.#record({ ...tx, receipt: packed(receipt) });
  }

  #record(tx: SentTransaction) {
    const others = this.#state.transactions.filter(({ hash }) => hash !== tx.hash);
    return this.#save([...others, tx].sort((a, b) => a.sentAt - b.sentAt));
  }

  async #save(transactions: SentTransaction[]) {
    this.#set({ transactions });
    await this.#journal.write(transactions);
  }

  #step(step: Step) {
    this.#set({ working: { step, startedAt: this.#state.working?.startedAt ?? Date.now() } });
  }

  #set(change: Partial<DepositsState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

const movesMoney = ({ purpose }: SentTransaction) => purpose === "deposit" || purpose === "take-back" || purpose === "unwrap" || purpose === "send";

/** For work done before anything is signed: whatever goes wrong, nothing was sent. */
async function before<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof Refused) throw new Stop(error.lacksFunds ? "lacks-funds" : "refused", error);
    if (error instanceof FeeRose) throw new Stop("fee-rose", error);
    if (error instanceof ListUnconfirmed) throw new Stop("list-unconfirmed", error);
    throw new Stop(error instanceof ProofFailed ? "proof" : "unreachable", error);
  }
}

// Two tabs at once would sign two transactions for the same place in the queue, or spend one note twice.
export async function oneTabAtATime<T>(work: () => Promise<T>): Promise<T | undefined> {
  return navigator.locks.request("cutout-deposit", { ifAvailable: true }, (lock) =>
    lock ? work() : Promise.resolve(undefined),
  );
}
