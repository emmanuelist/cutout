import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAmount } from "./amount";
import { DepositFlow } from "./DepositPanel";
import type { Deposits, DepositsState } from "./wallet/deposits";
import { Approvals, type ApprovalSources } from "./wallet/approvals";
import type { TunnelState } from "./net/tunnel";
import type { PendingNote } from "./sdk";
import { Wallet } from "./wallet/wallet";
import { Withdrawals, type Withdrawal, type WithdrawalChain } from "./wallet/withdrawals";
import { Links } from "./wallet/links";
import { Recovery, type Search } from "./wallet/recovery";
import { WalletPanel } from "./WalletPanel";
import { NetworkProvider } from "./network";
import { BSC, SEPOLIA, type Network } from "./wallet/networks";

beforeEach(() => {
  localStorage.clear();
});
afterEach(cleanup);

describe("WalletPanel", () => {
  it("will not save a wallet with a short password or unconfirmed words", async () => {
    render(<WalletPanel wallet={new Wallet()} />);
    fireEvent.click(screen.getByRole("button", { name: "Create a wallet" }));
    const password = await screen.findByLabelText("Choose a password for this device");
    expect(screen.getByRole("list", { name: "Recovery phrase" }).children).toHaveLength(12);
    fireEvent.change(password, { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the wallet" }));
    expect(screen.getByRole("alert").textContent).toMatch(/at least 10 characters/);
    fireEvent.change(password, { target: { value: "long enough now" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the wallet" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Write the words down/);
    expect(localStorage.length).toBe(0);
  });

  it("offers a reload when a download stalls, and says the words are not saved", async () => {
    const stuck = { newPhrase: () => Promise.resolve("one two"), save: () => new Promise<void>(() => undefined) };
    const wallet = Object.assign(new Wallet(), stuck);
    render(<WalletPanel wallet={wallet} />);
    fireEvent.click(screen.getByRole("button", { name: "Create a wallet" }));
    fireEvent.change(await screen.findByLabelText("Choose a password for this device"), { target: { value: "long enough now" } });
    fireEvent.click(screen.getByRole("checkbox"));
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: "Save the wallet" }));
      expect(screen.queryByRole("button", { name: "Reload the page" })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(screen.getByRole("button", { name: "Reload the page" })).toBeTruthy();
      expect(screen.getByText(/These 12 words are not saved yet/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves focus to each new step's title, so a screen reader says where you are", async () => {
    render(<WalletPanel wallet={new Wallet()} />);
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByRole("button", { name: "Create a wallet" }));
    const words = await screen.findByRole("heading", { name: "Write down these 12 words." });
    expect(document.activeElement).toBe(words);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Your wallet" }));
    fireEvent.click(screen.getByRole("button", { name: "Use a recovery phrase" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Enter your recovery phrase." }));
  });

  it("explains a mistyped recovery phrase", async () => {
    render(<WalletPanel wallet={new Wallet()} />);
    fireEvent.click(screen.getByRole("button", { name: "Use a recovery phrase" }));
    fireEvent.change(screen.getByLabelText("The 12 words, in order"), { target: { value: "one two three" } });
    fireEvent.change(screen.getByLabelText("Choose a password for this device"), { target: { value: "long enough now" } });
    fireEvent.click(screen.getByRole("button", { name: "Restore the wallet" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not a valid recovery phrase/);
  });
});

describe("the deposit", () => {
  const base: DepositsState = {
    loaded: true,
    account: { balance: 2_000_000_000_000_000n, minimum: 1n, maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 },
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
  const asp = (change: Partial<ApprovalSources> = {}) =>
    new Approvals({
      chainRoot: () => Promise.resolve(1n),
      download: () => new Promise(() => undefined),
      computeRoot: () => Promise.resolve(1n),
      labelOf: () => Promise.resolve(7n),
      ...change,
    });
  const relayer = (saved: Withdrawal[] = [], change: Partial<WithdrawalChain> = {}) =>
    new Withdrawals(
      {
        reachable: () => true,
        prepare: () => Promise.reject(new Error("timed out")),
        head: () => Promise.resolve({ block: 1n, time: 1 }),
        madeLink: () => Promise.resolve(false),
        spendsSince: () => Promise.resolve({ spends: [], until: 1 }),
        ...change,
      },
      { read: () => Promise.resolve(saved), write: () => Promise.resolve() },
      { pollMs: 1, waitMs: 1, exclusive: (work) => work() },
    );
  const OWN = "0x00000000000000000000000000000000000000AB";
  const searched = (last: Search | null = null, find = () => Promise.resolve([])) =>
    new Recovery(
      {
        reachable: () => true,
        notes: find,
        history: () => Promise.resolve({ snapshotBlockNumber: "0x20", deposits: [], transacts: [], ragequits: [] }),
        keys: () => Promise.reject(new Error("not asked")),
        links: () => Promise.reject(new Error("not asked")),
        owner: OWN,
      },
      { read: () => Promise.resolve(last), write: () => Promise.resolve() },
    );
  const noLinks = () => {
    const never = () => Promise.reject(new Error("not asked"));
    return new Links("sepolia", { reachable: () => true, secrets: never, recent: never, all: never }, { read: () => Promise.resolve(null), write: never });
  };
  const show = (state: Partial<DepositsState>, phase: "open" | "closed" = "open", approvals = asp(), withdrawals = relayer(), recovery = searched(), network: Network = SEPOLIA) => {
    const deposit = vi.fn();
    const settle = vi.fn();
    const takeBack = vi.fn();
    const priceSend = vi.fn();
    const send = vi.fn(() => Promise.resolve());
    const fixed = { ...base, ...state };
    const deposits = { state: fixed, subscribe: () => () => undefined, refresh: () => Promise.resolve(), load: () => Promise.resolve(), deposit, settle, takeBack, priceSend, send, dismiss: vi.fn() };
    render(
      <NetworkProvider value={network}>
        <DepositFlow
          deposits={deposits as unknown as Deposits}
          approvals={approvals}
          withdrawals={withdrawals}
          recovery={recovery}
          links={noLinks()}
          address={OWN}
          via={{ state: { phase } as TunnelState, subscribe: () => () => undefined }}
          onNetwork={vi.fn()}
        />
      </NetworkProvider>,
    );
    return { deposit, settle, takeBack, priceSend, send };
  };
  const sent = { purpose: "deposit", raw: "0xaa", hash: "0xbb", nonce: 1, sentAt: 1, note: { commitment: "0x1", value: "0x38d7ea4c68000" } as unknown as PendingNote } as const;

  it("turns the typed amount into exact wei, or asks again", () => {
    expect(readAmount("0.001")).toBe(1_000_000_000_000_000n);
    expect(readAmount(" 1.000000000000000001 ")).toBe(1_000_000_000_000_000_001n);
    for (const bad of ["", "1,5", "-1", "1e3", "0.0000000000000000001", "abc"]) expect(readAmount(bad)).toBeUndefined();
  });

  it("does not offer more than the balance can pay for", () => {
    const { deposit } = show({});
    fireEvent.change(screen.getByLabelText("Amount in test ETH"), { target: { value: "0.002" } });
    fireEvent.click(screen.getByRole("button", { name: "Deposit" }));
    expect(deposit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/for network fees/);
    fireEvent.change(screen.getByLabelText("Amount in test ETH"), { target: { value: "0.001" } });
    fireEvent.click(screen.getByRole("button", { name: "Deposit" }));
    expect(deposit).toHaveBeenCalledWith(1_000_000_000_000_000n);
  });

  it("offers no new deposit while one has no receipt", () => {
    const { settle } = show({ transactions: [sent], problem: "unconfirmed" });
    expect(screen.queryByRole("button", { name: "Deposit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(settle).toHaveBeenCalled();
  });

  it("shows the amount only once the chain's receipt has been read", () => {
    show({ transactions: [{ ...sent, outcome: "succeeded" }] }, "closed");
    expect(screen.getByText(/Open the tunnel to read its receipt/)).toBeTruthy();
    expect(screen.queryByText(/is in the pool/)).toBeNull();
    cleanup();
    const deposited = { value: 1_000_000_000_000_000n, commitment: 1n };
    show({
      transactions: [{ ...sent, outcome: "succeeded" }],
      receipts: new Map([["0xbb", { succeeded: true, block: 12n, fee: 1n, deposited }]]),
    });
    expect(screen.getByRole("heading", { name: /^0\.001\stest ETH is in the pool\.$/ })).toBeTruthy();
  });

  // The free servers keep a receipt for about 10,000 blocks: 75 minutes on BNB Chain.
  it("shows a deposit and a payment whose receipts are no longer kept, and says why the fee is missing", () => {
    const paid = { purpose: "send", raw: "0x1", hash: "0x5e", nonce: 2, sentAt: 2, sends: { to: OWN, value: "0x1" }, outcome: "succeeded" } as const;
    const figures = (fee?: { fee: bigint }) =>
      new Map([
        ["0xbb", { succeeded: true, block: 12n, ...fee, deposited: { value: 1_000_000_000_000_000n, commitment: 1n } }],
        ["0x5e", { succeeded: true, block: 9n, ...fee, paid: { to: OWN, value: 2_000_000_000_000_000n } }],
      ] as const);
    const transactions = [{ ...sent, outcome: "succeeded" as const }, paid];
    show({ transactions, receipts: figures({ fee: 1n }) });
    expect(screen.getAllByText("Network fee")).toHaveLength(2);
    expect(screen.queryByText(/no longer keeps/)).toBeNull();
    cleanup();
    show({ transactions, receipts: figures() });
    expect(screen.getByRole("heading", { name: /^0\.001\stest ETH is in the pool\.$/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^0\.002\stest ETH was sent\.$/ })).toBeTruthy();
    expect(screen.queryByText("Network fee")).toBeNull();
    expect(screen.getAllByText(/no longer keeps/)).toHaveLength(2);
  });

  it("tells an unread receipt from an unread balance", () => {
    const transactions = [{ ...sent, outcome: "succeeded" as const }];
    const silent = /did not answer through the tunnel/;
    show({ transactions, receiptsFailed: true });
    expect(screen.getByText(silent).closest("article")).not.toBeNull();
    cleanup();
    show({ transactions, accountFailed: true, account: undefined });
    expect(screen.getByText(silent).closest("article")).toBeNull();
  });

  it("asks before taking a deposit back, and offers it only when something can be sent", () => {
    const done = { transactions: [{ ...sent, outcome: "succeeded" as const }] };
    const { takeBack } = show(done);
    fireEvent.click(screen.getByRole("button", { name: "Take this deposit back" }));
    expect(screen.getByText(/anyone can see that this deposit went back/)).toBeTruthy();
    expect(screen.queryByText(/undo your private withdrawal/)).toBeNull();
    expect(takeBack).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep it in the pool" }));
    fireEvent.click(screen.getByRole("button", { name: "Take this deposit back" }));
    fireEvent.click(screen.getByRole("button", { name: /^Take back 0\.001\stest ETH$/ }));
    expect(takeBack).toHaveBeenCalledWith("0xbb", undefined, undefined);
    cleanup();
    show(done, "closed");
    expect(screen.queryByRole("button", { name: "Take this deposit back" })).toBeNull();
  });

  it("shows a returned deposit from its own receipt, and says where the money is when it failed", () => {
    const back = { purpose: "take-back", raw: "0xcc", hash: "0xdd", nonce: 2, sentAt: 2, takesBack: "0xbb" } as const;
    const deposit = { ...sent, outcome: "succeeded" as const };
    const returned = { value: 1_000_000_000_000_000n, commitment: 1n, to: "0x0a" } as const;
    show({
      transactions: [deposit, { ...back, outcome: "succeeded" }],
      receipts: new Map([["0xdd", { succeeded: true, block: 13n, fee: 1n, returned }]]),
    });
    const receipt = screen.getByRole("heading", { name: /^0\.001\stest ETH is back at your address\.$/ }).closest<HTMLElement>("article");
    if (!receipt) throw new Error("the receipt is not an article");
    expect(within(receipt).queryByText(/approv/i)).toBeNull();
    // Taken back, so the route does not claim an approval or a private withdrawal.
    expect(screen.getAllByText(/skipped, the deposit was taken back/)).toHaveLength(2);
    expect(screen.getByRole("listitem", { current: "step" }).textContent).toMatch(/^Received/);
    expect(screen.queryByRole("button", { name: "Take this deposit back" })).toBeNull();
    cleanup();
    show({ transactions: [deposit], problem: "unreachable", task: "take-back" });
    expect(screen.getByRole("heading", { name: "Your money is still in the pool." })).toBeTruthy();
    expect(screen.queryByText("Nothing was deposited.")).toBeNull();
  });

  it("never calls an unfinished or failed check an answer", async () => {
    const done = { transactions: [{ ...sent, outcome: "succeeded" as const }] };
    show(done);
    expect(screen.getByRole("heading", { name: "Checking approval…" })).toBeTruthy();
    cleanup();
    show(done, "open", asp({ download: () => Promise.reject(new Error("timed out")) }));
    expect(await screen.findByRole("heading", { name: "Approval not checked." })).toBeTruthy();
    expect(screen.queryByText(/Not approved yet/)).toBeNull();
  });

  const approvedList = () => asp({ download: () => Promise.resolve([7n]) });
  const inPool = {
    transactions: [{ ...sent, note: { commitment: "0x1", value: "0x38d7ea4c68000" } as unknown as PendingNote, outcome: "succeeded" as const }],
    receipts: new Map([["0xbb", { succeeded: true, block: 12n, fee: 1n, deposited: { value: 1_000_000_000_000_000n, commitment: 1n } }]] as const),
  };
  const type = (label: RegExp, value: string) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  };

  it("offers a private withdrawal only once the deposit is approved", async () => {
    show(inPool);
    expect(screen.queryByRole("button", { name: "Withdraw privately" })).toBeNull();
    cleanup();
    show(inPool, "open", approvedList());
    expect(await screen.findByRole("button", { name: "Withdraw privately" })).toBeTruthy();
  });

  it("checks the address and the amount, then shows the fee before anything is sent", async () => {
    const price = vi.fn(() => Promise.reject(new Error("not asked")));
    const prepare = () => Promise.resolve({ registers: false, estimate: () => Promise.resolve(4_000_000_000_000n), price, current: () => Promise.resolve(true) });
    show(inPool, "open", approvedList(), relayer([], { prepare }));
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw privately" }));
    const ask = () => fireEvent.click(screen.getByRole("button", { name: "See the fee" }));
    const complaint = () => screen.getByRole("alert").textContent;
    ask();
    expect(complaint()).toMatch(/not a valid address/);
    type(/Send it to/, "0x0000000000000000000000000000000000000000");
    ask();
    expect(complaint()).toMatch(/would be lost/);
    type(/Send it to/, OWN.toLowerCase());
    ask();
    expect(complaint()).toMatch(/show that the two are linked/);
    type(/Send it to/, "0x00000000000000000000000000000000000000cd");
    type(/Amount to arrive/, "0.001");
    ask();
    expect(complaint()).toMatch(/Enter less/);
    type(/Amount to arrive/, "0.0005");
    ask();
    const review = await screen.findByRole("group", { name: "Check the withdrawal" });
    expect(review.textContent).toMatch(/0\.0005\stest ETH/);
    expect(review.textContent).toMatch(/at most0\.000005\stest ETH/);
    expect(price).not.toHaveBeenCalled();
    // What was typed is still there after a change of mind.
    fireEvent.click(screen.getByRole("button", { name: "Change it" }));
    expect(screen.getByLabelText<HTMLInputElement>(/Amount to arrive/).value).toBe("0.0005");
  });

  it("shows a withdrawal as the pool recorded it, and what is left", async () => {
    const change = { commitment: "0x2", value: "0x1c6bf52634000" } as unknown as PendingNote;
    const done = {
      deposit: "0xbb", spends: "0x1", nullifier: "0x3", recipient: "0x0a", amount: "0x1", fee: "0x1", change, sentAt: 1, fromBlock: "0x1", fromTime: 1,
      outcome: "succeeded",
      withdrawn: { hash: "0xee", block: "0x14", total: "0x1", paid: { to: "0x0c", received: "0x1b48eb57e0000", fee: "0x1" } },
    } as const satisfies Withdrawal;
    const { takeBack } = show(inPool, "open", asp(), relayer([done]));
    expect(await screen.findByRole("heading", { name: /^0\.00048\stest ETH was withdrawn privately\.$/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^0\.0005\stest ETH is in the pool\.$/ })).toBeTruthy();
    expect(screen.getByText("0x0c")).toBeTruthy();
    // What is left can still be taken back, and only that, with a warning about what it gives away.
    fireEvent.click(screen.getByRole("button", { name: "Take the rest back" }));
    expect(screen.getByText(/undo your private withdrawal/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Take back 0\.0005/ }));
    expect(takeBack).toHaveBeenCalledWith("0xbb", change, undefined);
  });

  it("while a take-back is being confirmed, hides the withdrawal; after the rest comes back, the route keeps the private withdrawal", async () => {
    const change = { commitment: "0x2", value: "0x1c6bf52634000" } as unknown as PendingNote;
    const done = {
      deposit: "0xbb", spends: "0x1", nullifier: "0x3", recipient: "0x0a", amount: "0x1", fee: "0x1", change, sentAt: 1, fromBlock: "0x1", fromTime: 1,
      outcome: "succeeded",
      withdrawn: { hash: "0xee", block: "0x14", total: "0x1", paid: { to: "0x0c", received: "0x1b48eb57e0000", fee: "0x1" } },
    } as const satisfies Withdrawal;
    show(inPool, "open", asp(), relayer([done]));
    await screen.findByRole("heading", { name: /withdrawn privately/ });
    fireEvent.click(screen.getByRole("button", { name: "Take the rest back" }));
    expect(screen.queryByRole("button", { name: "Withdraw privately" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep it in the pool" }));
    cleanup();

    const back = { purpose: "take-back", raw: "0xcc", hash: "0xdd", nonce: 2, sentAt: 2, takesBack: "0xbb", outcome: "succeeded" } as const;
    const returned = { value: 500_000_000_000_000n, commitment: 2n, to: "0x0a" } as const;
    show(
      { ...inPool, transactions: [...inPool.transactions, back], receipts: new Map([["0xdd", { succeeded: true, block: 21n, fee: 1n, returned }]]) },
      "open",
      asp(),
      relayer([done]),
    );
    await screen.findByRole("heading", { name: /is back at your address/ });
    expect(screen.queryByText(/skipped/)).toBeNull();
    expect(screen.getByRole("listitem", { current: "step" }).textContent).toMatch(/^Received/);
  });

  const FRIEND = "0x00000000000000000000000000000000000000cd";
  const toFriend = {
    call: { to: FRIEND, data: "0x", value: 500_000_000_000_000n },
    maxFee: 21_000n,
    leaves: 7n,
    runsCode: false,
  } as const;

  describe("on BNB Chain", () => {
    const onBsc = (state: Partial<DepositsState>) => show(state, "open", asp(), relayer(), searched(), BSC);
    const MIN = 20_000_000_000_000_000n;
    const facts = { balance: 0n, minimum: 1n, maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 };

    it("asks for real BNB, says what funding it shows, and starts at the pool's minimum", () => {
      onBsc({ account: { ...facts, balance: 0n, minimum: MIN } });
      expect(screen.getByText(/Send at least 0\.02\d*\sBNB to the address above/)).toBeTruthy();
      expect(screen.getByText(/Whoever sends it is linked to this address in public/)).toBeTruthy();
      expect(screen.queryByText(/faucet/)).toBeNull();
      cleanup();
      const { deposit } = onBsc({ account: { ...facts, balance: 30_000_000_000_000_000n, minimum: MIN } });
      const amount = screen.getByLabelText("Amount in BNB");
      expect((amount as HTMLInputElement).value).toBe("0.02");
      expect(screen.getByText(/anyone can see this address and the amount on BNB Chain/)).toBeTruthy();
      fireEvent.change(amount, { target: { value: "0.01" } });
      fireEvent.click(screen.getByRole("button", { name: "Deposit" }));
      expect(screen.getByRole("alert").textContent).toMatch(/The pool takes 0\.02\sBNB or more/);
      fireEvent.change(amount, { target: { value: "0.02" } });
      fireEvent.click(screen.getByRole("button", { name: "Deposit" }));
      expect(deposit).toHaveBeenCalledWith(MIN);
    });

    it("names BNB Chain when it does not answer", () => {
      onBsc({ problem: "unreachable" });
      expect(screen.getByText(/^BNB Chain did not answer through the tunnel/)).toBeTruthy();
      expect(screen.queryByText(/Sepolia/)).toBeNull();
    });

    it("refuses to pay BNB Chain's pool or relay contract", () => {
      const { priceSend } = onBsc({});
      fireEvent.click(screen.getByRole("button", { name: "Send to another address" }));
      for (const to of [BSC.deployment.poolAddress, BSC.relayer.processorAddress]) {
        type(/Send from your deposit address/, to);
        fireEvent.click(screen.getByRole("button", { name: "See the network fee" }));
        expect(screen.getByRole("alert").textContent).toMatch(/would be lost/);
      }
      expect(priceSend).not.toHaveBeenCalled();
    });
  });

  it("checks the address and the amount before it works out a payment", () => {
    const { priceSend } = show({});
    fireEvent.click(screen.getByRole("button", { name: "Send to another address" }));
    const ask = () => fireEvent.click(screen.getByRole("button", { name: "See the network fee" }));
    for (const [to, complaint] of [
      ["0x12", /not a valid address/],
      ["0x4DECEef285a24CA05999870887C895042731D7cB", /would be lost/],
      [OWN.toLowerCase(), /own address/],
      [FRIEND, /Enter an amount/],
    ] as const) {
      type(/Send from your deposit address/, to);
      ask();
      expect(screen.getByRole("alert").textContent).toMatch(complaint);
    }
    expect(priceSend).not.toHaveBeenCalled();
    type(/Amount to send/, "0.0005");
    ask();
    expect(priceSend).toHaveBeenLastCalledWith(FRIEND, 500_000_000_000_000n);
    fireEvent.click(screen.getByRole("checkbox", { name: /Send everything/ }));
    ask();
    expect(priceSend).toHaveBeenLastCalledWith(FRIEND, "all");
  });

  it("shows the payment and its highest fee, and sends only when confirmed", () => {
    const { send } = show({ offer: toFriend });
    const review = screen.getByRole("group", { name: "Check the payment" });
    expect(review.textContent).toContain(FRIEND);
    expect(review.textContent).toMatch(/at most0\.000000000000021\stest ETH/);
    expect(review.textContent).not.toMatch(/undo your|runs code/);
    expect(screen.queryByRole("button", { name: "Deposit" })).toBeNull();
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Send 0\.0005/ }));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("warns before a payment that would give a private withdrawal away, and the other way round", async () => {
    const change = { commitment: "0x2", value: "0x1c6bf52634000" } as unknown as PendingNote;
    const out = {
      deposit: "0xbb", spends: "0x1", nullifier: "0x3", recipient: "0x00000000000000000000000000000000000000CD", amount: "0x1", fee: "0x1",
      change, sentAt: 1, fromBlock: "0x1", fromTime: 1, outcome: "succeeded",
    } as const satisfies Withdrawal;
    show({ ...inPool, offer: toFriend }, "open", asp(), relayer([out]));
    expect(await screen.findByText(/undo your private withdrawal/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send anyway" })).toBeTruthy();
    cleanup();

    const paid = { purpose: "send", raw: "0x1", hash: "0x5e", nonce: 2, sentAt: 2, sends: { to: FRIEND, value: "0x1" }, outcome: "succeeded" } as const;
    show({ ...inPool, transactions: [...inPool.transactions, paid] }, "open", approvedList());
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw privately" }));
    type(/Send it to/, FRIEND);
    type(/Amount to arrive/, "0.0005");
    fireEvent.click(screen.getByRole("button", { name: "See the fee" }));
    expect(screen.getByRole("alert").textContent).toMatch(/already sent money there/);
  });

  it("shows a payment as the chain recorded it", () => {
    const paid = { purpose: "send", raw: "0x1", hash: "0x5e", nonce: 2, sentAt: 2, sends: { to: FRIEND, value: "0x1" }, outcome: "succeeded" } as const;
    show({ transactions: [paid] });
    expect(screen.getByRole("heading", { name: "A payment from this wallet" })).toBeTruthy();
    cleanup();
    show({ transactions: [paid], receipts: new Map([["0x5e", { succeeded: true, block: 9n, fee: 1n, paid: { to: "0x0c", value: 2_000_000_000_000_000n } }]]) });
    expect(screen.getByRole("heading", { name: /^0\.002\stest ETH was sent\.$/ })).toBeTruthy();
    expect(screen.getByText("0x0c")).toBeTruthy();
  });

  const foundNote = { commitment: "0x9", value: "0x1c6bf52634000", label: "0x7" } as unknown as PendingNote;
  const foundOne = (kind: "deposit" | "change"): Search => ({
    found: [{ hash: "0xf0", kind, note: foundNote, block: "0x14", at: 1 }],
    spent: 0,
    upTo: "0x20",
  });

  it("offers to look for money with the phrase, and says what that downloads", async () => {
    let asked = 0;
    show({}, "open", asp(), relayer(), searched(null, () => ((asked += 1), Promise.reject(new Error("timed out")))));
    expect(screen.getByText(/Nobody learns which are yours/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Find money from this phrase" }));
    expect(await screen.findByRole("heading", { name: "The search did not finish." })).toBeTruthy();
    expect(asked).toBe(1);
  });

  it("shows money found with the phrase from the pool's history, and lets it go out either way", async () => {
    const { takeBack } = show({}, "open", approvedList(), relayer(), searched(foundOne("deposit")));
    expect(await screen.findByRole("heading", { name: /^0\.0005\stest ETH is in the pool\.$/ })).toBeTruthy();
    expect(screen.getByText(/Found with your recovery phrase/)).toBeTruthy();
    expect(screen.getByText("20")).toBeTruthy();
    expect(screen.getByText(/1 note in the pool, found with this phrase/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Withdraw privately" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take this deposit back" }));
    expect(screen.queryByText(/undo your private withdrawal/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Take back 0\.0005/ }));
    expect(takeBack).toHaveBeenCalledWith("0xf0", undefined, foundNote);
  });

  it("warns that taking back change from a private withdrawal links the two", async () => {
    show({}, "open", asp(), relayer(), searched(foundOne("change")));
    fireEvent.click(await screen.findByRole("button", { name: "Take the rest back" }));
    expect(screen.getByText(/undo your private withdrawal/)).toBeTruthy();
  });

  it("does not show twice what this device already knows", async () => {
    const same: Search = { found: [{ hash: "0xbb", kind: "deposit", note: { commitment: "0x1", value: "0x38d7ea4c68000" } as unknown as PendingNote, block: "0x14", at: 1 }], spent: 0, upTo: "0x20" };
    show(inPool, "open", asp(), relayer(), searched(same));
    expect(await screen.findByText(/1 note in the pool/)).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: /is in the pool\.$/ })).toHaveLength(1);
  });

  it("looks for an unanswered withdrawal, and offers nothing else for that deposit meanwhile", async () => {
    const change = { commitment: "0x2", value: "0x1" } as unknown as PendingNote;
    const lost = { deposit: "0xbb", spends: "0x1", nullifier: "0x3", recipient: "0x0a", amount: "0x1", fee: "0x1", change, sentAt: 1, fromBlock: "0x1", fromTime: 1 } as const;
    show(inPool, "open", approvedList(), relayer([lost]));
    expect(await screen.findByRole("heading", { name: "Not in the pool’s log yet." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Look again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Withdraw privately" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Take .* back$/ })).toBeNull();
  });

  it("looks again every minute until the deposit is approved, then stops", async () => {
    vi.useFakeTimers();
    try {
      const chainRoot = vi.fn<ApprovalSources["chainRoot"]>(() => Promise.resolve(1n));
      const approved = { now: [] as bigint[], root: 1n };
      const approvals = asp({
        chainRoot,
        download: () => Promise.resolve(approved.now),
        computeRoot: () => Promise.resolve(approved.root),
      });
      show({ transactions: [{ ...sent, outcome: "succeeded" }] }, "open", approvals);
      const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      await pass(0);
      expect(screen.getByRole("heading", { name: "Not approved yet." })).toBeTruthy();
      Object.assign(approved, { now: [7n], root: 2n });
      chainRoot.mockResolvedValue(2n);
      await pass(60_000);
      expect(screen.getByRole("heading", { name: "Approved by 0xbow." })).toBeTruthy();
      const calls = chainRoot.mock.calls.length;
      await pass(300_000);
      expect(chainRoot).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
