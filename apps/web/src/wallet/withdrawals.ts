import type { Hex } from "viem";
import type { PendingNote } from "../sdk";
import { NotDownloaded } from "../net/sameOrigin";
import { ListUnconfirmed, oneTabAtATime, ProofFailed, type SentTransaction } from "./deposits";
import type { PaymentLink } from "./paymentLink";
import type { Proven } from "./withdraw";

/** Read from the pool's public log, where the withdrawal was found by its nullifier. */
export type Withdrawn = {
  hash: Hex;
  block: Hex;
  /** Everything that left the pool, as the pool counts it. */
  total: Hex;
  /**
   * From the relay contract's own event in the same transaction, when it could still be read. What was
   * received is in the coin itself, and the fee as the pool counts it.
   */
  paid?: { to: Hex; received: Hex; fee: Hex };
};

/** Where the money goes: an address outside the pool, or another wallet's link inside it. */
export type Target = Hex | PaymentLink;
const isLink = (target: Target): target is PaymentLink => typeof target !== "string";

/** One withdrawal or payment handed to the relayer. Saved sealed before it is sent, with the note it leaves behind. */
export type Withdrawal = {
  /** The deposit this money came from. */
  deposit: Hex;
  /** The commitment of the note that was spent. */
  spends: Hex;
  nullifier: Hex;
  /** The address it was sent to. For a payment, the link's note address, which names nobody. */
  recipient: Hex;
  /** Set when this paid another wallet's link, and the money stayed in the pool. */
  pays?: { paymentId: Hex; commitment: Hex };
  /** Set when this only made this wallet known to the pool. It pays nothing out, and names its own address. */
  registers?: true;
  /** What had to arrive, in the coin itself. */
  amount: Hex;
  /** As the pool counts it. */
  fee: Hex;
  change: PendingNote;
  sentAt: number;
  /** The chain's newest block when it was sent, and that block's time in seconds. */
  fromBlock: Hex;
  fromTime: number;
  /** Unset until the chain has settled it. Only "succeeded" and "replaced" are final. */
  outcome?: "succeeded" | "refused" | "lapsed" | "replaced";
  withdrawn?: Withdrawn;
};

export type Spend = { nullifier: bigint; outputs: readonly bigint[]; withdrawn: Withdrawn };
/** The relayer's signed price, already checked against what we asked for. */
export type Price = { fee: bigint; total: bigint; prove(): Promise<Proven>; relay(proven: Proven): Promise<void> };
/** "Units" are what the pool counts: shares, when it holds the coin in a lending vault. */
export type Prepared = {
  /** The pool has never seen this wallet. Its first transaction makes it known, and can do nothing else. */
  registers: boolean;
  /** What must leave the pool, beside the fee, for this much of the coin to arrive. */
  unitsFor(amount: bigint): bigint;
  /** What is sure to arrive when this much leaves the pool. */
  arrives(units: bigint): bigint;
  estimate(units: bigint, recipient: Target): Promise<bigint>;
  /** `amount` is the least of the coin that must arrive. */
  price(units: bigint, recipient: Target, amount: bigint): Promise<Price>;
  /** Whether the pool's contracts would still accept a proof made from this. */
  current(): Promise<boolean>;
};

/** What a withdrawal needs from outside. Nothing here may name our note, proof or transaction. */
export type WithdrawalChain = {
  reachable(): boolean;
  /** `since` is the chain's time, in seconds: a copy of the pool's history from before it is not used. */
  prepare(note: PendingNote, onStep: (step: "history" | "approval") => void, since?: number): Promise<Prepared>;
  head(): Promise<{ block: bigint; time: number }>;
  /** Whether this wallet's own phrase made the link. Asks nobody. */
  madeLink(link: PaymentLink): Promise<boolean>;
  /** Every withdrawal by anyone since that block, and the time of the newest block read. */
  spendsSince(block: bigint): Promise<{ spends: Spend[]; until: number }>;
};

export type WithdrawalJournal = { read(): Promise<Withdrawal[]>; write(all: Withdrawal[]): Promise<void> };

export class NotApproved extends Error {
  override name = "NotApproved";
}
/** This payment is in the pool already, exactly as asked for. A second one could never be spent. */
export class AlreadyPaid extends Error {
  override name = "AlreadyPaid";
}
/** The pool has recorded this money as spent, by something this device did not send. */
export class AlreadySpent extends Error {
  override name = "AlreadySpent";
}
/** The pool does not know this wallet's key, and this relayer cannot register it. */
export class Unregistered extends Error {
  override name = "Unregistered";
}
/** The relayer read the request and would not send it. */
export class RelayRefused extends Error {
  override name = "RelayRefused";
}
/** The request never left this device. */
export class NotSent extends Error {
  override name = "NotSent";
}

export type WithdrawStep = "checking" | "history" | "approval" | "price" | "proving" | "sending" | "confirming";
export type WithdrawProblem =
  /** Nothing was sent. */
  | "unreachable"
  | "list-unconfirmed"
  | "not-approved"
  | "proof"
  /** A proving file was not downloaded when the page loaded, and is not fetched now. */
  | "files-missing"
  | "too-much"
  | "already-paid"
  | "own-link"
  | "link-expired"
  /** The pool does not know this wallet's key yet, and only its own address can register it here. */
  | "unregistered"
  | "fee-rose"
  | "unsaved"
  | "other-tab"
  | "not-sent"
  /** The relayer said no. */
  | "refused"
  /** It may have been sent, and is not onchain yet. */
  | "unconfirmed"
  | "lapsed"
  | "replaced";

export type Offer = {
  deposit: Hex;
  note: PendingNote;
  /** What arrives, in the coin itself. */
  amount: bigint;
  /** What leaves the pool for it, beside the fee. */
  units: bigint;
  recipient: Target;
  maxFee: bigint;
  /** Only makes this wallet known to the pool: nothing is paid out, and the recipient is its own address. */
  registers: boolean;
};

export type WithdrawalsState = {
  loaded: boolean;
  /** The deposit that the work, the offer or the problem is about. */
  deposit: Hex | undefined;
  working: { step: WithdrawStep; startedAt: number } | undefined;
  problem: WithdrawProblem | undefined;
  /** The work, the offer or the problem is a payment to a link. */
  paying: boolean;
  offer: Offer | undefined;
  withdrawals: readonly Withdrawal[];
};

// A price is signed for one minute. Five minutes of chain time after sending, it is not coming.
const LAPSES_AFTER_S = 300;
// Long enough to end in a definite answer, even when the relayer's own answer is lost at once.
const WAIT_MS = (LAPSES_AFTER_S + 60) * 1_000;

const KEEPS_OFFER: ReadonlySet<WithdrawProblem> = new Set(["unreachable", "proof", "unsaved", "not-sent"]);

class Stop extends Error {
  readonly problem: WithdrawProblem;
  constructor(problem: WithdrawProblem, cause?: unknown) {
    super(problem, { cause });
    this.problem = problem;
  }
}

/** What is left of a deposit: the note that can be spent now, and the withdrawals that led to it. */
export function remaining(deposit: PendingNote, withdrawals: readonly Withdrawal[]): { note: PendingNote; path: Withdrawal[] } {
  const path: Withdrawal[] = [];
  for (let note = deposit; ; ) {
    const next = withdrawals.find(({ spends, outcome }) => outcome === "succeeded" && spends === note.commitment);
    if (!next) return { note, path };
    path.push(next);
    note = next.change;
  }
}

const unsettled = ({ outcome }: Withdrawal) => outcome === undefined;
const key = ({ change }: Withdrawal) => change.commitment;

type Options = { pollMs?: number; waitMs?: number; exclusive?: typeof oneTabAtATime };

/**
 * Withdraws privately through a relayer. Two steps, because the fee is only known after the work
 * of getting ready: `begin` ends in an offer, and `confirm` sends it.
 */
export class Withdrawals {
  #state: WithdrawalsState = {
    loaded: false,
    deposit: undefined,
    working: undefined,
    problem: undefined,
    paying: false,
    offer: undefined,
    withdrawals: [],
  };
  #prepared: Prepared | undefined;
  readonly #listeners = new Set<() => void>();
  readonly #chain: WithdrawalChain;
  readonly #journal: WithdrawalJournal;
  readonly #pollMs: number;
  readonly #waitMs: number;
  readonly #exclusive: typeof oneTabAtATime;

  constructor(chain: WithdrawalChain, journal: WithdrawalJournal, options: Options = {}) {
    this.#chain = chain;
    this.#journal = journal;
    this.#pollMs = options.pollMs ?? 6_000;
    this.#waitMs = options.waitMs ?? WAIT_MS;
    this.#exclusive = options.exclusive ?? oneTabAtATime;
  }

  get state(): WithdrawalsState {
    return this.#state;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  async load(): Promise<void> {
    if (!this.#state.loaded) await this.#load().catch(() => undefined);
  }

  /** Gets everything ready and asks for the fee. Sends nothing to be mined. */
  begin({ hash, note: deposited }: Required<Pick<SentTransaction, "hash" | "note">>, amount: bigint | "all", recipient: Target): Promise<void> {
    return this.#run(hash, isLink(recipient), async () => {
      // An attempt we gave up on may have landed after all. Then the note is spent.
      await this.#settle(this.#state.withdrawals.filter(({ deposit }) => deposit === hash));
      this.#payable(recipient);
      if (isLink(recipient) && (await before(this.#chain.madeLink(recipient)))) throw new Stop("own-link");
      const { note } = remaining(deposited, this.#state.withdrawals);
      const prepared = await before(this.#prepare(note));
      this.#step("price");
      const held = BigInt(note.value);
      if (prepared.registers) {
        const maxFee = withRoom(await before(prepared.estimate(0n, note.ownerAddress)));
        if (maxFee > held) throw new Stop("too-much");
        this.#set({ offer: { deposit: hash, note, amount: 0n, units: 0n, recipient: note.ownerAddress, maxFee, registers: true } });
        return;
      }
      const maxFee = withRoom(await before(prepared.estimate(amount === "all" ? held : prepared.unitsFor(amount), recipient)));
      const units = amount === "all" ? held - maxFee : prepared.unitsFor(amount);
      const arriving = amount === "all" ? prepared.arrives(units) : amount;
      if (arriving <= 0n || units + maxFee > held) throw new Stop("too-much");
      this.#set({ offer: { deposit: hash, note, amount: arriving, units, recipient, maxFee, registers: false } });
    });
  }

  cancel(): void {
    if (!this.#state.working) this.#set({ offer: undefined, problem: undefined });
  }

  /** Sends what was offered, for no more than the fee that was shown. */
  async confirm(): Promise<void> {
    const { offer, paying } = this.#state;
    if (!offer) return;
    const { deposit, note, amount, units, recipient, maxFee, registers } = offer;
    await this.#run(deposit, paying, async () => {
      // The other tab may have spent it since the offer was made.
      if (this.#state.withdrawals.some((one) => one.spends === note.commitment && (unsettled(one) || one.outcome === "succeeded"))) {
        throw new Stop("other-tab");
      }
      this.#payable(recipient);
      let prepared = this.#prepared;
      if (!prepared || !(await before(prepared.current()))) prepared = await before(this.#prepare(note));
      this.#step("price");
      const { block, time } = await before(this.#chain.head());
      const price = await before(prepared.price(units, recipient, amount));
      if (price.fee > maxFee) {
        const higher = withRoom(price.fee);
        if (units + higher > BigInt(note.value)) throw new Stop("too-much");
        this.#set({ offer: { ...offer, maxFee: higher } });
        throw new Stop("fee-rose");
      }
      this.#step("proving");
      const proven = await before(price.prove());
      const withdrawal: Withdrawal = {
        deposit,
        spends: note.commitment,
        nullifier: proven.nullifier,
        recipient: isLink(recipient) ? recipient.noteAddressHash : recipient,
        ...(isLink(recipient) && proven.paid && { pays: { paymentId: recipient.paymentId, commitment: proven.paid } }),
        ...(registers && { registers }),
        amount: hex(amount),
        fee: hex(price.fee),
        change: proven.change,
        sentAt: Date.now(),
        fromBlock: hex(block),
        fromTime: time,
      };
      const earlier = this.#state.withdrawals;
      try {
        await this.#record(withdrawal);
      } catch (error) {
        this.#set({ withdrawals: earlier });
        throw new Stop("unsaved", error);
      }
      this.#step("sending");
      try {
        await price.relay(proven);
      } catch (error) {
        if (error instanceof NotSent) {
          await this.#save(earlier);
          throw new Stop("not-sent", error);
        }
        if (error instanceof RelayRefused) {
          await this.#record({ ...withdrawal, outcome: "refused" });
          throw new Stop("refused", error);
        }
        // No answer is not a "no". Only the pool's log can tell, so go and look.
      }
      await this.#confirm(withdrawal);
    });
    // Nothing left this device, so the same offer still stands.
    const { problem } = this.#state;
    if (problem && KEEPS_OFFER.has(problem)) this.#set({ offer });
  }

  /** Looks once more for a withdrawal that had no answer. Sends nothing. */
  settle(): Promise<void> {
    const open = this.#state.withdrawals.filter(unsettled);
    const [first] = open;
    if (!first) return Promise.resolve();
    return this.#run(first.deposit, first.pays !== undefined, async () => {
      this.#step("confirming");
      await this.#settle(open);
      const now = this.#state.withdrawals.find((one) => key(one) === key(first));
      if (now && unsettled(now)) throw new Stop("unconfirmed");
      if (now?.outcome === "lapsed" || now?.outcome === "replaced") throw new Stop(now.outcome);
    });
  }

  async #run(deposit: Hex, paying: boolean, work: () => Promise<void>): Promise<void> {
    if (this.#state.working) return;
    this.#set({ deposit, paying, problem: undefined, offer: undefined });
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
  }

  /** The same amount paid twice to one link can make the same note, and the pool lets a note be spent once. */
  #payable(target: Target) {
    if (!isLink(target)) return;
    const paid = this.#state.withdrawals.some(
      (one) => one.pays?.paymentId === target.paymentId && (unsettled(one) || one.outcome === "succeeded"),
    );
    if (paid) throw new Stop("already-paid");
    if (Date.now() > target.expiresAt * 1000) throw new Stop("link-expired");
  }

  async #prepare(note: PendingNote): Promise<Prepared> {
    this.#prepared = undefined;
    // An attempt that failed may have failed because another device had spent this money. Only a newer history shows that.
    const failed = this.#state.withdrawals.findLast(({ spends, outcome }) => spends === note.commitment && (outcome === "refused" || outcome === "lapsed"));
    this.#prepared = await this.#chain.prepare(
      note,
      (step) => {
        this.#step(step);
      },
      failed?.fromTime,
    );
    return this.#prepared;
  }

  async #confirm(withdrawal: Withdrawal) {
    this.#step("confirming");
    const giveUpAt = Date.now() + this.#waitMs;
    for (;;) {
      await this.#settle([withdrawal]).catch(() => undefined);
      const now = this.#state.withdrawals.find((one) => key(one) === key(withdrawal));
      if (now?.outcome === "succeeded") return;
      if (now?.outcome === "lapsed" || now?.outcome === "replaced") throw new Stop(now.outcome);
      if (Date.now() >= giveUpAt || !this.#chain.reachable()) throw new Stop("unconfirmed");
      await new Promise((resolve) => setTimeout(resolve, this.#pollMs));
    }
  }

  /** Compares these withdrawals with everything the pool has paid out since they were sent. */
  async #settle(some: readonly Withdrawal[]) {
    const waiting = some.filter(({ outcome }) => outcome !== "succeeded" && outcome !== "replaced");
    if (waiting.length === 0) return;
    const from = waiting.map(({ fromBlock }) => BigInt(fromBlock)).reduce((a, b) => (a < b ? a : b));
    const { spends, until } = await this.#chain.spendsSince(from);
    for (const one of waiting) {
      const spend = spends.find(({ nullifier }) => nullifier === BigInt(one.nullifier));
      if (spend) {
        const made = [one.change.commitment, ...(one.pays ? [one.pays.commitment] : [])];
        const ours = made.every((commitment) => spend.outputs.includes(BigInt(commitment)));
        await this.#record(ours ? { ...one, outcome: "succeeded", withdrawn: spend.withdrawn } : { ...one, outcome: "replaced" });
      } else if (unsettled(one) && until > one.fromTime + LAPSES_AFTER_S) {
        await this.#record({ ...one, outcome: "lapsed" });
      }
    }
  }

  async #load() {
    this.#set({ withdrawals: await this.#journal.read(), loaded: true });
  }

  #record(withdrawal: Withdrawal) {
    const others = this.#state.withdrawals.filter((one) => key(one) !== key(withdrawal));
    return this.#save([...others, withdrawal].sort((a, b) => a.sentAt - b.sentAt));
  }

  async #save(withdrawals: readonly Withdrawal[]) {
    this.#set({ withdrawals });
    await this.#journal.write([...withdrawals]);
  }

  #step(step: WithdrawStep) {
    this.#set({ working: { step, startedAt: this.#state.working?.startedAt ?? Date.now() } });
  }

  #set(change: Partial<WithdrawalsState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

const hex = (value: bigint): Hex => `0x${value.toString(16)}`;

/** A quarter more than today's fee, so that a small rise in gas does not stop the withdrawal. */
const withRoom = (fee: bigint) => (fee * 5n + 3n) / 4n;

/** For work done before anything is sent. */
async function before<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof NotApproved) throw new Stop("not-approved", error);
    if (error instanceof ListUnconfirmed) throw new Stop("list-unconfirmed", error);
    if (error instanceof RelayRefused) throw new Stop("refused", error);
    if (error instanceof NotDownloaded) throw new Stop("files-missing", error);
    if (error instanceof AlreadyPaid) throw new Stop("already-paid", error);
    if (error instanceof AlreadySpent) throw new Stop("replaced", error);
    if (error instanceof Unregistered) throw new Stop("unregistered", error);
    throw new Stop(error instanceof ProofFailed ? "proof" : "unreachable", error);
  }
}
