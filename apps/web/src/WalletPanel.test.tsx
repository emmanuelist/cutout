import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAmount } from "./amount";
import { DepositFlow } from "./DepositPanel";
import type { Hex } from "viem";
import { feeReserve, type Deposits, type DepositsState, type Receipt, type TokenFacts } from "./wallet/deposits";
import { Approvals, type ApprovalSources } from "./wallet/approvals";
import type { TunnelState } from "./net/tunnel";
import type { PendingNote } from "./sdk";
import { fakeScreen } from "./awake.fixture";
import { Wallet } from "./wallet/wallet";
import { AlreadySpent, Withdrawals, type Withdrawal, type WithdrawalChain } from "./wallet/withdrawals";
import { Links } from "./wallet/links";
import { Recovery, type History, type Search } from "./wallet/recovery";
import { WalletPanel } from "./WalletPanel";
import { NetworkProvider } from "./network";
import { RatesProvider } from "./money";
import { readReceipt } from "./wallet/networkDeposits";
import { BSC, NATIVE, SEPOLIA, type Network } from "./wallet/networks";
import { Rates } from "./wallet/rates";
import { RATE, receiptOf, USDT } from "./wallet/usdt.fixture";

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
    account: { balance: 2_000_000_000_000_000n, minimum: 1n, tokens: [], maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 },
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
  const searched = (
    last: Search | null = null,
    find = () => Promise.resolve([]),
    history: () => Promise<History> = () => Promise.resolve({ snapshotBlockNumber: "0x20", deposits: [], transacts: [], ragequits: [] }),
  ) =>
    new Recovery(
      {
        reachable: () => true,
        notes: find,
        history,
        keys: () => Promise.reject(new Error("not asked")),
        links: () => Promise.reject(new Error("not asked")),
        owner: OWN,
        network: BSC,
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
    const unwrap = vi.fn();
    const fixed = { ...base, ...state };
    const deposits = { state: fixed, subscribe: () => () => undefined, refresh: () => Promise.resolve(), load: () => Promise.resolve(), deposit, settle, takeBack, unwrap, priceSend, send, dismiss: vi.fn() };
    const rates = new Rates({ read: () => Promise.resolve(null), write: () => Promise.resolve() });
    rates.learn(USDT.tokenId, RATE);
    render(
      <NetworkProvider value={network}>
        <RatesProvider value={rates}>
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
        </RatesProvider>
      </NetworkProvider>,
    );
    return { deposit, settle, takeBack, unwrap, priceSend, send };
  };
  const sent = { purpose: "deposit", raw: "0xaa", hash: "0xbb", nonce: 1, sentAt: 1, note: { commitment: "0x1", value: "0x38d7ea4c68000", tokenId: NATIVE } as unknown as PendingNote } as const;
  /** The step's buttons that look like the next thing to press. The ledger's never do (base.css). */
  const leads = () => [...document.querySelectorAll(".step button:not(.quiet)")].map((one) => one.textContent);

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
    expect(deposit).toHaveBeenCalledWith(1_000_000_000_000_000n, NATIVE);
  });

  it("keeps a phone's screen on while something is being done, and not while it waits for the user", async () => {
    const phone = fakeScreen();
    show({});
    await act(() => Promise.resolve());
    expect(phone.keptOn()).toBe(0);
    cleanup();
    show({ working: { step: "proving", startedAt: 0 } });
    await act(() => Promise.resolve());
    expect(phone.keptOn()).toBe(1);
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
    transactions: [{ ...sent, outcome: "succeeded" as const }],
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

  it("offers both private ways out before the public one", async () => {
    show(inPool, "open", approvedList());
    await screen.findByRole("button", { name: "Withdraw privately" });
    const names = [...document.querySelectorAll(".step button")].map((one) => one.textContent);
    expect(names).toEqual(["Withdraw privately", "Pay someone privately", "Take this deposit back"]);
  });

  it("checks the address and the amount, then shows the fee before anything is sent", async () => {
    const price = vi.fn(() => Promise.reject(new Error("not asked")));
    const same = (amount: bigint) => amount;
    const prepare = () => Promise.resolve({ registers: false, unitsFor: same, arrives: same, estimate: () => Promise.resolve(4_000_000_000_000n), price, current: () => Promise.resolve(true) });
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
    const change = { commitment: "0x2", value: "0x1c6bf52634000", tokenId: NATIVE } as unknown as PendingNote;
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
    const change = { commitment: "0x2", value: "0x1c6bf52634000", tokenId: NATIVE } as unknown as PendingNote;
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
    to: FRIEND,
    amount: 500_000_000_000_000n,
    tokenId: NATIVE,
    maxFee: 21_000n,
    leaves: 7n,
    runsCode: false,
  } as const;

  describe("on BNB Chain", () => {
    const onBsc = (state: Partial<DepositsState>) => show(state, "open", asp(), relayer(), searched(), BSC);
    const MIN = 20_000_000_000_000_000n;
    const facts = { balance: 0n, minimum: 1n, tokens: [], maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 };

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
      expect(deposit).toHaveBeenCalledWith(MIN, NATIVE);
    });

    it("names BNB Chain when it does not answer", () => {
      onBsc({ problem: "unreachable" });
      expect(screen.getByText(/^BNB Chain did not answer through the tunnel/)).toBeTruthy();
      expect(screen.queryByText(/Sepolia/)).toBeNull();
    });

    const usdt = (whole: string) => readAmount(whole) ?? 0n;
    const token = (change: Partial<TokenFacts> = {}): TokenFacts => ({ tokenId: USDT.tokenId, balance: 0n, minimum: usdt("10.07"), loose: 0n, ...change });
    const withUsdt = (change: Partial<TokenFacts> = {}, balance = usdt("0.001")) => ({ account: { ...facts, balance, minimum: MIN, tokens: [token(change)] } });
    const coin = (name: string) => within(screen.getByRole("group", { name: "Coin" })).getByRole<HTMLInputElement>("radio", { name });
    const FEES = feeReserve(facts, false, USDT.tokenId);

    it("asks for USDT and a little BNB once USDT is chosen, and says what the pool does with it", () => {
      onBsc(withUsdt({}, 0n));
      expect(coin("BNB").checked).toBe(true);
      expect(screen.queryByText(/Aave/)).toBeNull();
      fireEvent.click(coin("USDT"));
      expect(screen.getByText(/Send at least 10\.07\sUSDT and 0\.000003\d+\sBNB to the address above/)).toBeTruthy();
      expect(screen.getByText(/lend it on Aave/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Deposit" })).toBeNull();
    });

    it("starts with the coin that is there, and says how many transactions a deposit of it takes", () => {
      const { deposit } = onBsc(withUsdt({ balance: usdt("25") }));
      expect(coin("USDT").checked).toBe(true);
      expect(screen.getByText(/^0\.001\sBNB and 25\sUSDT at block 9/)).toBeTruthy();
      const amount = screen.getByLabelText<HTMLInputElement>("Amount in USDT");
      expect(amount.value).toBe("20");
      expect(screen.getByText(/four transactions/)).toBeTruthy();
      const press = (value: string) => {
        fireEvent.change(amount, { target: { value } });
        fireEvent.click(screen.getByRole("button", { name: "Deposit" }));
      };
      press("5");
      expect(screen.getByRole("alert").textContent).toMatch(/The pool takes 10\.07\sUSDT or more/);
      press("25.01");
      expect(screen.getByRole("alert").textContent).toMatch(/The most you can deposit is 25\sUSDT/);
      expect(deposit).not.toHaveBeenCalled();
      press("25");
      expect(deposit).toHaveBeenCalledWith(usdt("25"), USDT.tokenId);
    });

    it("says how much more is needed when some of it is there", () => {
      onBsc(withUsdt({ balance: usdt("10") }));
      fireEvent.click(coin("USDT"));
      expect(screen.getByText(/Send at least 0\.07\sUSDT more to the address above/)).toBeTruthy();
      expect(screen.getByText(/the pool takes 10\.07\sUSDT or more\./)).toBeTruthy();
      cleanup();
      onBsc({ account: { ...facts, balance: usdt("0.019"), minimum: MIN } });
      expect(screen.getByText(/Send at least 0\.00100\d\sBNB more to the address above/)).toBeTruthy();
    });

    it("has one button to press next, and hands that to the form that is open", () => {
      for (const [state, next] of [
        [withUsdt({}, 0n), "Read again"],
        [withUsdt({ balance: usdt("25") }), "Deposit"],
        // Not read yet, so there is nothing to deposit from.
        [{ account: undefined, accountFailed: true }, "Read again"],
      ] as const) {
        onBsc(state);
        expect(leads()).toEqual([next]);
        fireEvent.click(screen.getByRole("button", { name: "Make a payment link" }));
        expect(leads()).toEqual(["Make the link"]);
        fireEvent.click(screen.getByRole("button", { name: "Not now" }));
        expect(leads()).toEqual([next]);
        cleanup();
      }
      onBsc({ ...withUsdt({ balance: usdt("25"), loose: usdt("7") }), task: "unwrap", problem: "unreachable" });
      expect(leads()).toEqual(["Turn it into USDT"]);
      cleanup();
      // A payment is waiting to be confirmed in the ledger.
      onBsc({ ...withUsdt({}, 0n), offer: toFriend });
      expect(leads()).toEqual([]);
    });

    it("suggests no more than is there", () => {
      onBsc(withUsdt({ balance: usdt("12.5") }));
      expect(screen.getByLabelText<HTMLInputElement>("Amount in USDT").value).toBe("12.5");
    });

    it("asks only for the fee when that is all that is missing, and for nothing the pool would not take", () => {
      onBsc(withUsdt({ balance: usdt("25") }, FEES - 1n));
      expect(coin("USDT").checked).toBe(true);
      expect(screen.getByText(/Your USDT is here\. The network fees are paid in BNB, so also send at least 0\.0{17}1\sBNB/)).toBeTruthy();
      expect(screen.queryByText(/Send at least 10/)).toBeNull();
      cleanup();
      const paused: TokenFacts = { tokenId: USDT.tokenId, balance: usdt("25"), loose: 0n };
      onBsc({ account: { ...facts, balance: usdt("0.001"), minimum: MIN, tokens: [paused] } });
      fireEvent.click(coin("USDT"));
      expect(screen.getByText(/takes no new USDT now/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Deposit" })).toBeNull();
    });

    // From the real contracts, on a copy of BNB Chain (E-031).
    const recorded = (name: "deposit" | "takeBack" | "unwrap") => readReceipt(receiptOf(name), BSC, receiptOf(name).from);
    const inShares = recorded("deposit").deposited;
    if (!inShares) throw new Error("no deposit in the fixture");
    const shares = {
      ...sent,
      note: { commitment: `0x${inShares.commitment.toString(16)}`, value: `0x${inShares.value.toString(16)}`, tokenId: USDT.tokenId } as unknown as PendingNote,
      outcome: "succeeded" as const,
    };

    it("shows a USDT deposit as what it is worth now, with what went in and how the pool holds it", () => {
      onBsc({ transactions: [shares], receipts: new Map<Hex, Receipt>([["0xbb", recorded("deposit")]]) });
      const receipt = screen.getByRole("heading", { name: /^20\sUSDT is in the pool\.$/ }).closest("article");
      expect(receipt?.textContent).toMatch(/Deposited19\.999980056735280248\sUSDT/);
      expect(receipt?.textContent).toMatch(/19\.872252095766040679\sppUSDT, each worth 1\.00642772119387328\sUSDT at \d\d:\d\d:\d\d\sUTC/);
    });

    it("says that taking USDT back needs more than one step, and calls it back only after the last one", () => {
      const pool = { transactions: [shares], receipts: new Map<Hex, Receipt>([["0xbb", recorded("deposit")]]) } as const;
      const { takeBack } = onBsc(pool);
      fireEvent.click(screen.getByRole("button", { name: "Take this deposit back" }));
      expect(screen.getByRole("group", { name: "Take this deposit back" }).textContent).toMatch(/three transactions/);
      fireEvent.click(screen.getByRole("button", { name: /^Take back 20\sUSDT$/ }));
      expect(takeBack).toHaveBeenCalledWith("0xbb", undefined, undefined);
      cleanup();

      const back = { purpose: "take-back", raw: "0xcc", hash: "0xdd", nonce: 2, sentAt: 2, takesBack: "0xbb", tokenId: USDT.tokenId, outcome: "succeeded" } as const;
      const receipts = new Map<Hex, Receipt>([["0xdd", recorded("takeBack")], ["0xef", recorded("unwrap")]]);
      onBsc({ transactions: [shares, back], receipts });
      expect(screen.getByRole("heading", { name: /^12\.932\sUSDT left the pool, but is still in shares\.$/ })).toBeTruthy();
      expect(screen.queryByText(/is back at your address/)).toBeNull();
      cleanup();
      onBsc({ transactions: [shares, back, { purpose: "unwrap", raw: "0xce", hash: "0xef", nonce: 3, sentAt: 3, unwraps: "0xbb", tokenId: USDT.tokenId, outcome: "succeeded" }], receipts });
      const receipt = screen.getByRole("heading", { name: /^12\.932\sUSDT is back at your address\.$/ }).closest("article");
      expect(receipt?.textContent).toMatch(/Arrived12\.931999307316501473\sUSDT/);
    });

    it("puts the last step of a take-back after its receipt, and does not say everything twice", () => {
      const back = { purpose: "take-back", raw: "0xcc", hash: "0xdd", nonce: 2, sentAt: 2, takesBack: "0xbb", tokenId: USDT.tokenId, outcome: "succeeded" } as const;
      const unfinished = { ...withUsdt({ loose: usdt("12.85") }), transactions: [shares, back], receipts: new Map<Hex, Receipt>([["0xdd", recorded("takeBack")]]) };
      onBsc(unfinished);
      const receipt = screen.getByRole("heading", { name: /^12\.932\sUSDT left the pool, but is still in shares\.$/ });
      const button = screen.getByRole("button", { name: "Turn it into USDT" });
      expect(receipt.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByText("Up to two more transactions turn it into USDT, for a network fee in BNB.")).toBeTruthy();
      expect(leads()).toEqual(["Turn it into USDT"]);
      cleanup();
      onBsc({ ...unfinished, task: "unwrap", problem: "lacks-funds" });
      // Once in the receipt, and once in what went wrong.
      expect(screen.getAllByText(/still in shares/)).toHaveLength(2);
      expect(screen.getByText(/Send a little BNB to the address under “Your wallet”, then finish\.$/)).toBeTruthy();
    });

    it("offers to finish when shares are left at the address, but not for dust", () => {
      const { unwrap } = onBsc(withUsdt({ loose: usdt("7") }));
      expect(screen.getByText(/7\.045\sUSDT/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Turn it into USDT" }));
      expect(unwrap).toHaveBeenCalledWith(USDT.tokenId);
      cleanup();
      onBsc(withUsdt({ loose: 9n }));
      expect(screen.queryByRole("button", { name: "Turn it into USDT" })).toBeNull();
    });

    it("says where the money is when turning the shares back stops", () => {
      onBsc({ ...withUsdt({ loose: usdt("7") }), task: "unwrap", problem: "lacks-funds" });
      expect(screen.getByRole("heading", { name: /Not enough BNB for the network fee/ })).toBeTruthy();
      expect(screen.getByText(/^The money is out of the pool, at your address, but still in shares\./)).toBeTruthy();
      expect(screen.queryByText(/still in the pool/)).toBeNull();
    });

    it("sends USDT from the address too, and keeps the fee in BNB apart", () => {
      const { priceSend } = onBsc(withUsdt({ balance: usdt("25") }));
      fireEvent.click(screen.getByRole("button", { name: "Send to another address" }));
      const form = within(screen.getByRole("form", { name: "Send to another address" }));
      fireEvent.click(form.getByRole("radio", { name: "USDT" }));
      type(/Send from your deposit address/, FRIEND);
      type(/Amount to send, in USDT/, "5");
      fireEvent.click(screen.getByRole("button", { name: "See the network fee" }));
      expect(priceSend).toHaveBeenCalledWith(FRIEND, usdt("5"), USDT.tokenId);
      cleanup();
      const call = { to: USDT.vault.token, data: "0xa9059cbb", value: 0n } as const;
      onBsc({ offer: { call, to: FRIEND, amount: usdt("5"), tokenId: USDT.tokenId, maxFee: 21_000n, leaves: usdt("20"), runsCode: true } });
      const review = screen.getByRole("group", { name: "Check the payment" });
      expect(review.textContent).toMatch(/Arrives5\sUSDTAt0x0{38}cd/);
      expect(review.textContent).toMatch(/at most0\.000000000000021\sBNB/);
      expect(review.textContent).toMatch(/at least20\sUSDT/);
      expect(review.textContent).toMatch(/accepts USDT/);
      expect(screen.getByRole("button", { name: /^Send 5\sUSDT$/ })).toBeTruthy();
      cleanup();
      const paid = { purpose: "send", raw: "0x1", hash: "0x5e", nonce: 2, sentAt: 2, sends: { to: FRIEND, value: "0x1", tokenId: USDT.tokenId }, outcome: "succeeded" } as const;
      onBsc({ transactions: [paid], receipts: new Map([["0x5e", { succeeded: true, block: 9n, fee: 1n, paid: { to: FRIEND, value: usdt("5"), tokenId: USDT.tokenId } }]]) });
      expect(screen.getByRole("heading", { name: /^5\sUSDT was sent\.$/ })).toBeTruthy();
    });

    it("names a token it cannot show, found with the phrase, and says that it stays where it is", async () => {
      const last: Search = { found: [], upTo: "0x20", unknown: ["0x55d398326f99059ff775485246999027b3197955"] };
      show({}, "open", asp(), relayer(), searched(last), BSC);
      expect(await screen.findByText(/a token that Cutout cannot show or move/)).toBeTruthy();
      expect(screen.getByText(/0x55d398326f99059ff775485246999027b3197955/)).toBeTruthy();
      expect(screen.queryByText(/Nothing in the pool/)).toBeNull();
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
    expect(priceSend).toHaveBeenLastCalledWith(FRIEND, 500_000_000_000_000n, NATIVE);
    fireEvent.click(screen.getByRole("checkbox", { name: /Send everything/ }));
    ask();
    expect(priceSend).toHaveBeenLastCalledWith(FRIEND, "all", NATIVE);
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
    const change = { commitment: "0x2", value: "0x1c6bf52634000", tokenId: NATIVE } as unknown as PendingNote;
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

  const foundNote = { commitment: "0x9", value: "0x1c6bf52634000", tokenId: NATIVE, label: "0x7" } as unknown as PendingNote;
  const foundOne = (kind: "deposit" | "change"): Search => ({
    found: [{ hash: "0xf0", kind, note: foundNote, block: "0x14", at: 1 }],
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

  it("says how much the search downloads on this network", async () => {
    const forever = () => new Promise<never>(() => undefined);
    for (const network of [BSC, SEPOLIA]) {
      for (const [recovery, size] of [[searched(null, forever, forever), network.sizes.history], [searched(null, forever), network.sizes.notes]] as const) {
        show({}, "open", asp(), relayer(), recovery, network);
        fireEvent.click(screen.getByRole("button", { name: "Find money from this phrase" }));
        expect((await screen.findByText(/^Keep this page open/)).textContent).toContain(size);
        cleanup();
      }
    }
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
    const same: Search = { found: [{ hash: "0xbb", kind: "deposit", note: { commitment: "0x1", value: "0x38d7ea4c68000", tokenId: NATIVE } as unknown as PendingNote, block: "0x14", at: 1 }], upTo: "0x20" };
    show(inPool, "open", asp(), relayer(), searched(same));
    expect(await screen.findByText(/1 note in the pool/)).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: /is in the pool\.$/ })).toHaveLength(1);
  });

  // The same recovery phrase on two devices: what the other one did is in the pool's record, and not in this one's.
  describe("money that was spent from another device", () => {
    const after = (found: Search["found"]): Search => ({ found, gone: ["0x1"], upTo: "0x20" });

    it("is not shown as still in the pool once a search has seen it, and what is left of it is", async () => {
      show(inPool, "open", approvedList(), relayer(), searched(after(foundOne("change").found)));
      expect(await screen.findByRole("heading", { name: "This deposit is spent." })).toBeTruthy();
      expect(screen.getByText(/this device has no record of sending it/)).toBeTruthy();
      expect(screen.getAllByRole("heading", { name: /is in the pool\.$/ }).map((one) => one.textContent)).toEqual([expect.stringMatching(/^0\.0005/)]);
      expect(await screen.findAllByRole("button", { name: "Withdraw privately" })).toHaveLength(1);
      expect(screen.getAllByRole("button", { name: "Pay someone privately" })).toHaveLength(1);
      cleanup();
      show(inPool, "open", approvedList(), relayer(), searched(after([])));
      expect(await screen.findByRole("heading", { name: "Out of the pool" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Withdraw privately|back$/ })).toBeNull();
    });

    it("is still this device's own while it waits for its withdrawal", async () => {
      const change = { commitment: "0x2", value: "0x1", tokenId: NATIVE } as unknown as PendingNote;
      const open = { deposit: "0xbb", spends: "0x1", nullifier: "0x3", recipient: "0x0a", amount: "0x1", fee: "0x1", change, sentAt: 1, fromBlock: "0x1", fromTime: 1 } as const;
      show(inPool, "open", approvedList(), relayer([open]), searched(after([])));
      expect(await screen.findByRole("heading", { name: "Not in the pool’s log yet." })).toBeTruthy();
      expect(screen.queryByRole("heading", { name: "This deposit is spent." })).toBeNull();
    });

    it("may be why the chain refuses a take-back, so that does not claim to know where the money is", () => {
      show({ ...inPool, task: "take-back", problem: "refused" });
      const said = screen.getByRole("heading", { name: "Sepolia refused it." }).nextElementSibling?.textContent;
      expect(said).not.toMatch(/still in the pool/);
      expect(said).toMatch(/another device.*search/i);
    });

    it("is found out before anything is sent, and the search for what is left is right there", async () => {
      show(inPool, "open", approvedList(), relayer([], { prepare: () => Promise.reject(new AlreadySpent()) }), searched(null, () => new Promise(() => undefined)));
      fireEvent.click(await screen.findByRole("button", { name: "Withdraw privately" }));
      type(/Send it to/, FRIEND);
      type(/Amount to arrive/, "0.0005");
      fireEvent.click(screen.getByRole("button", { name: "See the fee" }));
      expect(await screen.findByRole("heading", { name: "This withdrawal cannot happen." })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "This deposit is spent." })).toBeTruthy();
      expect(screen.queryByText(/in the pool\.$/)).toBeNull();
      expect(leads()).toEqual(["Find money from this phrase"]);
      expect(screen.queryByRole("button", { name: "Take this deposit back" })).toBeNull();
      const step = document.querySelector<HTMLElement>(".step") ?? document.body;
      expect(screen.getAllByRole("button", { name: "Find money from this phrase" })).toHaveLength(1);
      fireEvent.click(within(step).getByRole("button", { name: "Find money from this phrase" }));
      expect(await within(step).findByRole("heading", { name: "Getting every note the pool has published…" })).toBeTruthy();
    });
  });

  it("looks for an unanswered withdrawal, and offers nothing else for that deposit meanwhile", async () => {
    const change = { commitment: "0x2", value: "0x1", tokenId: NATIVE } as unknown as PendingNote;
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
