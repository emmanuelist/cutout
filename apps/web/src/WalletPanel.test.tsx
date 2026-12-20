import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAmount } from "./amount";
import { DepositFlow } from "./DepositPanel";
import type { Deposits, DepositsState } from "./wallet/deposits";
import { Approvals, type ApprovalSources } from "./wallet/approvals";
import type { TunnelState } from "./net/tunnel";
import type { PendingNote } from "./sdk";
import { Wallet } from "./wallet/wallet";
import { WalletPanel } from "./WalletPanel";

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
    reading: false,
    working: undefined,
    problem: undefined,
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
  const show = (state: Partial<DepositsState>, phase: "open" | "closed" = "open", approvals = asp()) => {
    const deposit = vi.fn();
    const settle = vi.fn();
    const fixed = { ...base, ...state };
    const deposits = { state: fixed, subscribe: () => () => undefined, refresh: () => Promise.resolve(), load: () => Promise.resolve(), deposit, settle };
    render(
      <DepositFlow
        deposits={deposits as unknown as Deposits}
        approvals={approvals}
        via={{ state: { phase } as TunnelState, subscribe: () => () => undefined }}
      />,
    );
    return { deposit, settle };
  };
  const sent = { purpose: "deposit", raw: "0xaa", hash: "0xbb", nonce: 1, sentAt: 1, note: {} as PendingNote } as const;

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

  it("never calls an unfinished or failed check an answer", async () => {
    const done = { transactions: [{ ...sent, outcome: "succeeded" as const }] };
    show(done);
    expect(screen.getByRole("heading", { name: "Checking approval…" })).toBeTruthy();
    cleanup();
    show(done, "open", asp({ download: () => Promise.reject(new Error("timed out")) }));
    expect(await screen.findByRole("heading", { name: "Approval not checked." })).toBeTruthy();
    expect(screen.queryByText(/Not approved yet/)).toBeNull();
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
