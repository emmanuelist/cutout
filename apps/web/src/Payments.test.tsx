import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { mnemonicToAccount } from "viem/accounts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DepositFlow } from "./DepositPanel";
import type { TunnelState } from "./net/tunnel";
import { NetworkProvider } from "./network";
import { openedLink } from "./openedLink";
import type { PendingNote } from "./sdk";
import { Approvals } from "./wallet/approvals";
import type { Deposits, DepositsState } from "./wallet/deposits";
import { Links, type LinksSaved, type LinkSources, type Published } from "./wallet/links";
import { linkSecrets } from "./wallet/linkSecrets";
import { SEPOLIA } from "./wallet/networks";
import { payer } from "./wallet/paid.fixture";
import { linkCode, linkFor, readLink, type PaymentLink } from "./wallet/paymentLink";
import { Recovery } from "./wallet/recovery";
import { Wallet } from "./wallet/wallet";
import { Unregistered, Withdrawals, type Prepared, type Price, type Spend, type Withdrawal } from "./wallet/withdrawals";
import { WalletPanel } from "./WalletPanel";

// A well-known test phrase. It holds nothing anywhere.
const ACCOUNT = mnemonicToAccount("test test test test test test test test test test test junk");
const secrets = linkSecrets(ACCOUNT, SEPOLIA.id);
const LINK: PaymentLink = {
  network: "sepolia",
  amount: 300_000_000_000_000n,
  paymentId: `0x${"0a".repeat(32)}`,
  noteAddressHash: `0x${"1b".repeat(32)}`,
  paymentPubKey: `0x${"fe".repeat(32)}`,
  expiresAt: Math.floor(Date.now() / 1000) + 600,
};
const openAt = (hash: string) => {
  act(() => {
    history.replaceState(null, "", hash);
    dispatchEvent(new HashChangeEvent("hashchange"));
  });
};
const openWith = (link: PaymentLink) => {
  openAt(new URL(linkFor(link, location.origin)).hash);
};
const request = () => screen.getByRole("region", { name: "Payment request" });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: RegExp, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

afterEach(() => {
  cleanup();
  openedLink.clear();
});

const note = (commitment: string, value: bigint) => ({ commitment, value: `0x${value.toString(16)}` }) as unknown as PendingNote;
const deposited = { purpose: "deposit", raw: "0xaa", hash: "0xbb", nonce: 1, sentAt: 1, note: note("0x1", 1_000_000_000_000_000n), outcome: "succeeded" } as const;
const HOLDS = {
  transactions: [deposited],
  receipts: new Map([["0xbb", { succeeded: true, block: 12n, fee: 1n, deposited: { value: 1_000_000_000_000_000n, commitment: 1n } }]] as const),
};
const WITHDRAWN = { hash: "0xee", block: "0x14", total: "0x9184e72a000" } as const;

type Setup = {
  deposits?: Partial<DepositsState>;
  phase?: "open" | "closed";
  approved?: boolean;
  prepared?: Partial<Prepared>;
  price?: Partial<Price>;
  saved?: Withdrawal[];
  links?: LinksSaved;
  sources?: Partial<LinkSources>;
};

/** An open wallet on Sepolia, with a relayer that charges 0.00001 and a pool that records at once. */
function flow({ deposits = {}, phase = "open", approved = true, prepared = {}, price = {}, saved = [], links, sources = {} }: Setup = {}) {
  const register = vi.fn(() => Promise.resolve());
  const dismiss = vi.fn();
  const settle = vi.fn(() => Promise.resolve());
  const takeBack = vi.fn();
  const onNetwork = vi.fn();
  const spends: Spend[] = [];
  const priced = vi.fn((amount: bigint): Promise<Price> =>
    Promise.resolve({
      fee: 10_000_000_000_000n,
      total: amount,
      prove: () => Promise.resolve({ nullifier: "0x77", change: note("0x2b", 690_000_000_000_000n), paid: "0x2c" } as unknown as Awaited<ReturnType<Price["prove"]>>),
      relay: () => {
        spends.push({ nullifier: 0x77n, outputs: [0x2bn, 0x2cn], withdrawn: WITHDRAWN });
        return Promise.resolve();
      },
      ...price,
    }),
  );
  const withdrawals = new Withdrawals(
    {
      reachable: () => true,
      prepare: () =>
        Promise.resolve({ registers: false, estimate: () => Promise.resolve(10_000_000_000_000n), price: priced, current: () => Promise.resolve(true), ...prepared }),
      head: () => Promise.resolve({ block: 1n, time: 1 }),
      madeLink: () => Promise.resolve(false),
      spendsSince: () => Promise.resolve({ spends, until: 1 }),
    },
    { read: () => Promise.resolve(saved), write: () => Promise.resolve() },
    { pollMs: 1, waitMs: 1, exclusive: (work) => work() },
  );
  const recent = vi.fn<LinkSources["recent"]>(() => Promise.resolve({ events: [], recorded: new Map(), from: 0n, upTo: 9n, since: 0 }));
  const state: DepositsState = {
    loaded: true,
    account: { balance: 0n, minimum: 1n, maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 },
    accountFailed: false, receiptsFailed: false, reading: false, working: undefined, problem: undefined, task: "deposit", offer: undefined, transactions: [], receipts: new Map(),
    ...deposits,
  };
  const nothing = () => Promise.resolve();
  const mine = new Links(
    "sepolia",
    { reachable: () => phase === "open", secrets: () => secrets, recent, all: () => Promise.reject(new Error("not asked")), ...sources },
    { read: () => Promise.resolve(links ?? null), write: nothing },
  );
  render(
    <NetworkProvider value={SEPOLIA}>
      <DepositFlow
        deposits={{ state, subscribe: () => () => undefined, refresh: nothing, load: nothing, settle, register, dismiss, takeBack } as unknown as Deposits}
        approvals={
          new Approvals({ chainRoot: () => Promise.resolve(1n), download: () => Promise.resolve([approved ? 7n : 8n]), computeRoot: () => Promise.resolve(1n), labelOf: () => Promise.resolve(7n) })
        }
        withdrawals={withdrawals}
        recovery={
          new Recovery(
            { reachable: () => true, notes: () => Promise.resolve([]), history: () => Promise.reject(new Error("not asked")), keys: () => Promise.reject(new Error("not asked")), links: () => secrets, owner: ACCOUNT.address },
            { read: () => Promise.resolve(null), write: nothing },
          )
        }
        links={mine}
        address={ACCOUNT.address}
        via={{ state: { phase } as TunnelState, subscribe: () => () => undefined }}
        onNetwork={onNetwork}
      />
    </NetworkProvider>,
  );
  return { register, dismiss, settle, takeBack, onNetwork, priced, recent, withdrawals, links: mine };
}

describe("opening a payment link", () => {
  it("says what it asks for before there is a wallet, and keeps saying it while the page is read", () => {
    openWith(LINK);
    render(<WalletPanel wallet={new Wallet()} />);
    expect(request().textContent).toMatch(/You were asked for\s*0\.0003\stest ETH/);
    expect(request().textContent).toContain(linkCode(LINK));
    expect(screen.getByRole("button", { name: "Create a wallet" })).toBeTruthy();
    // Like any link into a page, it takes the reader to what it is about.
    expect(request().contains(document.activeElement)).toBe(true);
    openAt("#how");
    expect(request().textContent).toMatch(/0\.0003/);
    press("Not now");
    expect(screen.queryByRole("region", { name: "Payment request" })).toBeNull();
    expect(location.hash).toBe("");
  });

  it("refuses a damaged or expired one, and says what to do", () => {
    openAt("#pay=AAAA");
    render(<WalletPanel wallet={new Wallet()} />);
    expect(request().textContent).toMatch(/damaged/);
    expect(request().textContent).not.toMatch(/You were asked for/);
    openWith({ ...LINK, expiresAt: 1 });
    expect(request().textContent).toMatch(/expired/);
  });
});

describe("paying a link", () => {
  it("knows this wallet's own link at once, and does not tell its maker to deposit for it", async () => {
    const { paymentId, noteAddressHash, paymentPubKey } = (await secrets).at(3);
    openWith({ ...LINK, paymentId, noteAddressHash, paymentPubKey });
    flow();
    expect(await within(request()).findByRole("heading", { name: "You made this link yourself." })).toBeTruthy();
    expect(request().textContent).not.toMatch(/deposit more than/);
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
  });

  it("shows what they receive and what the fee can be, then pays inside the pool", async () => {
    openWith(LINK);
    const { priced } = flow({ deposits: HOLDS });
    fireEvent.click(await screen.findByRole("button", { name: /^Pay 0\.0003\stest ETH$/ }));
    const review = await screen.findByRole("group", { name: "Check the payment" });
    expect(review.textContent).toMatch(/They receive0\.0003\stest ETH/);
    expect(review.textContent).toContain(linkCode(LINK));
    expect(review.textContent).toMatch(/at least0\.0006875\stest ETH/);
    // The payee gets the deposit's label, so this must not claim that nobody can tell.
    expect(review.textContent).toMatch(/may be able to tell which deposit/);
    expect(priced).not.toHaveBeenCalled();

    fireEvent.click(within(review).getByRole("button", { name: /^Pay 0\.0003/ }));
    expect(await screen.findByText("You paid this link.")).toBeTruthy();
    const receipt = screen.getByRole("heading", { name: /^0\.0003\stest ETH was paid privately\.$/ }).closest("section");
    expect(receipt?.textContent).toMatch(/does not show the amount/);
    expect(receipt?.textContent).toContain(linkCode(LINK));
    expect(receipt?.textContent).not.toContain(LINK.noteAddressHash);
    expect(screen.queryByRole("button", { name: /^Pay 0/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Withdraw privately" })).toBeTruthy();
  });

  it("offers nothing to press until an approved deposit covers it, and says what is missing", async () => {
    openWith(LINK);
    flow();
    expect(request().textContent).toMatch(/deposit more than 0\.0003\stest ETH/);
    cleanup();
    flow({ deposits: HOLDS, approved: false });
    await screen.findByRole("heading", { name: "Not approved yet." });
    expect(request().textContent).toMatch(/once your deposit is approved/);
    cleanup();
    openWith({ ...LINK, amount: 1_000_000_000_000_000n });
    flow({ deposits: HOLDS });
    await screen.findByRole("heading", { name: "Approved by 0xbow." });
    expect(request().textContent).toMatch(/one deposit/);
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
  });

  it("offers to switch when the link is for the other network", () => {
    openWith({ ...LINK, network: "bsc" });
    const { onNetwork } = flow({ deposits: HOLDS });
    expect(request().textContent).toMatch(/0\.0003\sBNB/);
    press("Switch to BNB Chain");
    expect(onNetwork).toHaveBeenCalledWith("bsc");
  });

  it("words a problem as a payment, at the request, and leaves the money where it is", async () => {
    openWith(LINK);
    flow({ deposits: HOLDS, prepared: { estimate: () => Promise.reject(new Unregistered()) } });
    fireEvent.click(await screen.findByRole("button", { name: /^Pay 0\.0003/ }));
    expect(await within(request()).findByRole("heading", { name: /not registered/ })).toBeTruthy();
    expect(within(request()).getByRole("button", { name: "Register this wallet" })).toBeTruthy();
    expect(screen.queryByText(/withdrawal did not/)).toBeNull();
    // Putting the request away also puts its problem away.
    press("Not now");
    expect(screen.queryByRole("region", { name: "Payment request" })).toBeNull();
  });

  it("takes a link pasted from a message, and refuses anything else", async () => {
    flow({ deposits: HOLDS });
    fireEvent.click(await screen.findByRole("button", { name: "Pay someone privately" }));
    const submit = () => {
      press("Open the link");
    };
    type(/payment link they sent/, "0x00000000000000000000000000000000000000cd");
    submit();
    expect(screen.getByRole("alert").textContent).toMatch(/not a Cutout payment link/);
    type(/payment link they sent/, linkFor(LINK, "https://cutout.example").slice(0, -2));
    submit();
    expect(screen.getByRole("alert").textContent).toMatch(/damaged/);
    type(/payment link they sent/, `Here you go: ${linkFor(LINK, "https://cutout.example")} thanks!`);
    submit();
    expect(request().textContent).toMatch(/0\.0003/);
    await waitFor(() => {
      expect(request().contains(document.activeElement)).toBe(true);
    });
  });
});

describe("getting paid", () => {
  const made = { index: 5, amount: "0x110d9316ec000", createdAt: Date.now(), expiresAt: Math.floor(Date.now() / 1000) + 600 } as const;
  const arrived = async (value = 300_000_000_000_000n): Promise<LinksSaved> => {
    const { noteAddressHash, noteSecret } = (await secrets).at(5);
    return { made: [made], received: [{ index: 5, hash: "0xf5", block: "0x15", note: { ...note("0x5c", value), noteAddressHash, noteSecret, ownerAddress: ACCOUNT.address } }] };
  };

  it("makes a link that asks for exactly what was typed, without the tunnel", async () => {
    const { recent } = flow({ phase: "closed" });
    press("Make a payment link");
    type(/Amount to ask for/, "0");
    press("Make the link");
    expect(screen.getByRole("alert").textContent).toMatch(/Enter an amount/);
    type(/Amount to ask for/, "0.0003");
    press("Make the link");
    const link = await screen.findByLabelText<HTMLInputElement>("Your payment link");
    expect(readLink(new URL(link.value).hash)).toMatchObject({ ok: { amount: 300_000_000_000_000n, network: "sepolia" } });
    expect(screen.getByText(/Open the tunnel to see whether it was paid/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy the link" })).toBeTruthy();
    expect(recent).not.toHaveBeenCalled();
  });

  it("looks by itself while a link is unpaid, and says when it last looked", async () => {
    const { recent } = flow({ links: { made: [made], received: [] } });
    expect(await screen.findByText(/Not paid yet/)).toBeTruthy();
    await waitFor(() => {
      expect(recent).toHaveBeenCalledOnce();
    });
    expect(await screen.findByText(/Last looked at \d\d:\d\d:\d\d/)).toBeTruthy();
  });

  it("does not say unpaid when it has not looked far enough back", async () => {
    flow({ links: { made: [{ ...made, createdAt: 1 }], received: [] }, sources: { recent: () => Promise.resolve({ events: [], recorded: new Map(), from: 5n, upTo: 9n, since: Date.now() }) } });
    expect(await screen.findByRole("button", { name: "Look further back" })).toBeTruthy();
    expect(screen.queryByText(/Not paid yet/)).toBeNull();
  });

  it("announces money that arrives while the page is open", async () => {
    const paid = await payer();
    let pool: Published = { events: [], recorded: new Map() };
    const { links } = flow({ links: { made: [made], received: [] }, sources: { recent: () => Promise.resolve({ ...pool, from: 0n, upTo: 9n, since: 0 }) } });
    await screen.findByText(/Not paid yet/);
    const announced = () => screen.getAllByRole("status").some((one) => /0\.0003\stest ETH was paid to you/.test(one.textContent));
    expect(announced()).toBe(false);
    const link = await links.linkOf(5);
    if (!link) throw new Error("no link");
    pool = paid(link);
    await act(() => links.check());
    expect(announced()).toBe(true);
  });

  it("shows money that was paid to it, already approved, and marks the steps that were not needed", async () => {
    flow({ links: await arrived() });
    expect(await screen.findByRole("heading", { name: /^0\.0003\stest ETH was paid to you inside the pool\.$/ })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Withdraw privately" })).toBeTruthy();
    expect(screen.getAllByText(/skipped, you were paid inside the pool/)).toHaveLength(2);
    // Taking it back would show who paid, and there is no need while it can go out privately.
    expect(screen.queryByRole("button", { name: /^Take/ })).toBeNull();
  });

  it("can still get the money out if the payer's deposit is no longer approved, and says whom that shows", async () => {
    const { takeBack } = flow({ links: await arrived(), approved: false });
    fireEvent.click(await screen.findByRole("button", { name: "Take it out in public" }));
    expect(screen.getByText(/whoever paid you/)).toBeTruthy();
    press(/^Take out 0\.0003/);
    expect(takeBack).toHaveBeenCalledWith("0xf5", undefined, expect.objectContaining({ commitment: "0x5c" }));
  });

  it("says so when less arrived than was asked for", async () => {
    flow({ links: await arrived(100_000_000_000_000n) });
    expect(await screen.findByText(/0\.0001\stest ETH of the 0\.0003\stest ETH asked for/)).toBeTruthy();
  });

  it("says that a first withdrawal shows this wallet's address, because the relayer registers it", async () => {
    flow({ links: await arrived(), prepared: { registers: true } });
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw privately" }));
    type(/Send it to/, "0x00000000000000000000000000000000000000cd");
    type(/Amount to arrive/, "0.0001");
    press("See the fee");
    const review = await screen.findByRole("group", { name: "Check the withdrawal" });
    expect(review.textContent).toContain(ACCOUNT.address);
    expect(review.textContent).not.toMatch(/your own address never appears/);
  });

  it("offers to register a wallet that the relayer cannot register", async () => {
    const { register } = flow({ links: await arrived(), prepared: { estimate: () => Promise.reject(new Unregistered()) } });
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw privately" }));
    type(/Send it to/, "0x00000000000000000000000000000000000000cd");
    type(/Amount to arrive/, "0.0001");
    press("See the fee");
    const go = await screen.findByRole("button", { name: "Register this wallet" });
    // The form waits its turn, with what was typed kept.
    expect(screen.queryByRole("button", { name: "See the fee" })).toBeNull();
    press("Not now");
    expect(screen.getByLabelText<HTMLInputElement>(/Amount to arrive/).value).toBe("0.0001");
    press("See the fee");
    fireEvent.click(await screen.findByRole("button", { name: "Register this wallet" }));
    expect(go).toBeTruthy();
    expect(register).toHaveBeenCalledOnce();
  });

  it("offers to register again when that was cut off, and nothing else until it is done or put away", async () => {
    const { register, dismiss } = flow({ links: await arrived(), deposits: { task: "register", problem: "unreachable" } });
    expect(await screen.findByRole("heading", { name: "The wallet was not registered." })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Approved by 0xbow." })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Withdraw privately" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pay someone privately" })).toBeNull();
    press("Register this wallet");
    expect(register).toHaveBeenCalledOnce();
    press("Not now");
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("sends nobody to register through a closed tunnel", async () => {
    flow({ links: await arrived(), phase: "closed", deposits: { task: "register", problem: "unreachable" } });
    expect(await screen.findByRole("heading", { name: "The wallet was not registered." })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Register this wallet" })).toBeNull();
    expect(screen.getByRole("button", { name: "Go to the tunnel" })).toBeTruthy();
    // The money is in the pool already, so it is not told to deposit.
    expect(screen.getByText("Open the tunnel to go on. Nothing is sent while it is closed.")).toBeTruthy();
  });

  it("goes on with the second key once the first one's receipt is found", async () => {
    const waiting = { purpose: "keys", raw: "0xaa", hash: "0xcc", nonce: 1, sentAt: 1 } as const;
    const { register, settle } = flow({ links: await arrived(), deposits: { task: "register", problem: "unconfirmed", transactions: [waiting] } });
    expect(await screen.findByRole("heading", { name: "No receipt yet." })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Register this wallet" })).toBeNull();
    press("Check again");
    expect(register).toHaveBeenCalledOnce();
    expect(settle).not.toHaveBeenCalled();
  });
});
