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
import { RatesProvider } from "./money";
import { worth } from "./wallet/coins";
import { BSC, NATIVE, SEPOLIA, type Network } from "./wallet/networks";
import { Rates } from "./wallet/rates";
import { RATE, USDT } from "./wallet/usdt.fixture";
import { payer } from "./wallet/paid.fixture";
import { linkCode, linkFor, readLink, type PaymentLink } from "./wallet/paymentLink";
import { Recovery } from "./wallet/recovery";
import { Wallet } from "./wallet/wallet";
import { AlreadySpent, Unregistered, Withdrawals, type Prepared, type Price, type Spend, type Withdrawal } from "./wallet/withdrawals";
import { WalletPanel } from "./WalletPanel";

// A well-known test phrase. It holds nothing anywhere.
const ACCOUNT = mnemonicToAccount("test test test test test test test test test test test junk");
const secrets = linkSecrets(ACCOUNT, SEPOLIA.id);
const LINK: PaymentLink = {
  network: "sepolia",
  tokenId: NATIVE,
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
/** The step's buttons that look like the next thing to press. The ledger's never do (base.css). */
const leads = () => [...document.querySelectorAll(".step button:not(.quiet)")].map((one) => one.textContent);

afterEach(() => {
  cleanup();
  openedLink.clear();
});

const note = (commitment: string, value: bigint, tokenId: string = NATIVE) =>
  ({ commitment, value: `0x${value.toString(16)}`, tokenId, ownerAddress: ACCOUNT.address }) as unknown as PendingNote;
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
  network?: Network;
};

const same = (amount: bigint) => amount;

/** An open wallet, on Sepolia unless told otherwise, with a relayer that charges 0.00001 and a pool that records at once. */
function flow({ deposits = {}, phase = "open", approved = true, prepared = {}, price = {}, saved = [], links, sources = {}, network = SEPOLIA }: Setup = {}) {
  const register = vi.fn(() => Promise.resolve());
  const dismiss = vi.fn();
  const settle = vi.fn(() => Promise.resolve());
  const takeBack = vi.fn();
  const onNetwork = vi.fn();
  const spends: Spend[] = [];
  const priced = vi.fn<Prepared["price"]>((units): Promise<Price> =>
    Promise.resolve({
      fee: 10_000_000_000_000n,
      total: units,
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
        Promise.resolve({
          registers: false, unitsFor: same, arrives: same, estimate: () => Promise.resolve(10_000_000_000_000n), price: priced, current: () => Promise.resolve(true),
          // Once the pool knows the wallet, it is known.
          ...(spends.length > 0 ? { ...prepared, registers: false } : prepared),
        }),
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
    account: { balance: 0n, minimum: 1n, tokens: [], maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 },
    accountFailed: false, receiptsFailed: false, reading: false, working: undefined, problem: undefined, task: "deposit", offer: undefined, transactions: [], receipts: new Map(),
    ...deposits,
  };
  const nothing = () => Promise.resolve();
  const mine = new Links(
    network.key,
    { reachable: () => phase === "open", secrets: () => secrets, recent, all: () => Promise.reject(new Error("not asked")), ...sources },
    { read: () => Promise.resolve(links ?? null), write: nothing },
  );
  const rates = new Rates({ read: () => Promise.resolve(null), write: nothing });
  rates.learn(USDT.tokenId, RATE);
  render(
    <NetworkProvider value={network}>
      <RatesProvider value={rates}>
      <DepositFlow
        deposits={{ state, subscribe: () => () => undefined, refresh: nothing, load: nothing, settle, register, dismiss, takeBack } as unknown as Deposits}
        approvals={
          new Approvals({ chainRoot: () => Promise.resolve(1n), download: () => Promise.resolve([approved ? 7n : 8n]), computeRoot: () => Promise.resolve(1n), labelOf: () => Promise.resolve(7n) })
        }
        withdrawals={withdrawals}
        recovery={
          new Recovery(
            { reachable: () => true, notes: () => Promise.resolve([]), history: () => Promise.reject(new Error("not asked")), keys: () => Promise.reject(new Error("not asked")), links: () => secrets, owner: ACCOUNT.address, network },
            { read: () => Promise.resolve(null), write: nothing },
          )
        }
        links={mine}
        address={ACCOUNT.address}
        via={{ state: { phase } as TunnelState, subscribe: () => () => undefined }}
        onNetwork={onNetwork}
      />
      </RatesProvider>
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
    cleanup();
    // With nothing in the pool either, switching still comes before funding this network.
    flow();
    expect(leads()).toEqual(["Switch to BNB Chain"]);
  });

  it("says how much test money is plenty for a bigger link", () => {
    openWith(LINK);
    flow();
    expect(screen.getByText(/0\.002\stest ETH is plenty/)).toBeTruthy();
    cleanup();
    openWith({ ...LINK, amount: 10_000_000_000_000_000n });
    flow();
    expect(screen.getByText(/0\.011\stest ETH is plenty/)).toBeTruthy();
  });

  it("does not offer money again that another device has spent, but can pay from another deposit", async () => {
    openWith(LINK);
    const spent = { prepared: { estimate: () => Promise.reject(new AlreadySpent()) } };
    flow({ deposits: HOLDS, ...spent });
    fireEvent.click(await screen.findByRole("button", { name: /^Pay 0\.0003/ }));
    expect(await within(request()).findByRole("heading", { name: "This payment cannot happen." })).toBeTruthy();
    expect(request().textContent).not.toMatch(/first deposit more than/);
    expect(screen.getByRole("heading", { name: "This deposit is spent." })).toBeTruthy();
    expect(leads()).toEqual(["Find money from this phrase"]);
    cleanup();

    const second = { ...deposited, hash: "0xbd", note: note("0x3", 900_000_000_000_000n) } as const;
    flow({ deposits: { transactions: [deposited, second] }, ...spent });
    fireEvent.click(await screen.findByRole("button", { name: /^Pay 0\.0003/ }));
    expect(await screen.findByRole("heading", { name: "This deposit is spent." })).toBeTruthy();
    expect(within(request()).getByRole("button", { name: /^Pay 0\.0003/ })).toBeTruthy();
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

describe("paying in USDT", () => {
  const ASKED = 25n * 10n ** 18n;
  const asks: PaymentLink = { ...LINK, network: "bsc", tokenId: USDT.tokenId, amount: ASKED };
  /** Money in the pool on BNB Chain: `units` are shares for USDT, and wei for BNB. */
  const holds = (units: bigint, tokenId: string) => ({
    transactions: [{ ...deposited, note: note("0x1", units, tokenId) }],
    receipts: new Map([["0xbb", { succeeded: true, block: 12n, fee: 1n, deposited: { value: units, commitment: 1n } }]] as const),
  });
  const inShares: Partial<Prepared> = {
    unitsFor: (amount) => (amount * 10n ** 18n) / RATE + 1n,
    arrives: (units) => worth(USDT, units, RATE),
    estimate: () => Promise.resolve(22_842_000_000_000_000n),
  };

  it("pays from a USDT deposit, and says every amount in USDT", async () => {
    openWith(asks);
    const { priced } = flow({ network: BSC, deposits: holds(30n * 10n ** 18n, USDT.tokenId), prepared: inShares });
    expect(request().textContent).toMatch(/You were asked for\s*25\sUSDT/);
    fireEvent.click(await screen.findByRole("button", { name: /^Pay 25\sUSDT$/ }));
    const review = await screen.findByRole("group", { name: "Check the payment" });
    expect(review.textContent).toMatch(/They receive25\sUSDT/);
    // 0.022842 shares and a quarter more, in USDT.
    expect(review.textContent).toMatch(/at mostabout 0\.029\sUSDT exactly 0\.0285525\sppUSDT/);
    expect(review.textContent).toMatch(/at least5\.1641\sUSDT/);
    expect(review.textContent).not.toMatch(/BNB/);
    fireEvent.click(within(review).getByRole("button", { name: /^Pay 25\sUSDT$/ }));
    expect(await screen.findByText("You paid this link.")).toBeTruthy();
    expect(priced).toHaveBeenCalledWith((ASKED * 10n ** 18n) / RATE + 1n, expect.objectContaining({ paymentId: asks.paymentId }), ASKED);
  });

  it("never offers to pay it out of BNB, however much there is", async () => {
    openWith(asks);
    flow({ network: BSC, deposits: holds(30n * 10n ** 18n, NATIVE) });
    await screen.findByRole("heading", { name: "Approved by 0xbow." });
    expect(request().textContent).toMatch(/first deposit more than 25\sUSDT/);
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
  });

  it("counts what the shares are worth, not how many there are", async () => {
    openWith(asks);
    // Fewer than 25 shares, and worth a little more than 25 USDT.
    flow({ network: BSC, deposits: holds(24_900_000_000_000_000_000n, USDT.tokenId), prepared: inShares });
    expect(await screen.findByRole("button", { name: /^Pay 25\sUSDT$/ })).toBeTruthy();
    cleanup();
    flow({ network: BSC, deposits: holds(24_800_000_000_000_000_000n, USDT.tokenId), prepared: inShares });
    await screen.findByRole("heading", { name: "Approved by 0xbow." });
    expect(request().textContent).toMatch(/the most you have in one is 24\.9594\sUSDT/);
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
  });

  it("offers the link's own coin to somebody with nothing yet, and enough of it", () => {
    openWith(asks);
    const usdt = { tokenId: USDT.tokenId, balance: 100n * 10n ** 18n, minimum: 10n ** 19n, loose: 0n };
    flow({ network: BSC, deposits: { account: { balance: 10n ** 18n, minimum: 1n, tokens: [usdt], maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 } } });
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "USDT" }).checked).toBe(true);
    // The relayer's fee comes out of it too.
    expect(screen.getByLabelText<HTMLInputElement>("Amount in USDT").value).toBe("25.5");
  });

  const here = (balance: bigint) => ({
    account: { balance: 10n ** 18n, minimum: 1n, tokens: [{ tokenId: USDT.tokenId, balance, minimum: 10n ** 19n, loose: 0n }], maxFeePerGas: 1_000_000n, block: 9n, readAt: 0 },
  });

  it("turns to the coin of a link that is opened after another coin was picked, and lets that be changed", () => {
    const chosen = () => screen.getByRole<HTMLInputElement>("radio", { name: "USDT" }).checked;
    // Too little BNB for a deposit, so it starts with the USDT that is there.
    flow({ network: BSC, deposits: { account: { ...here(100n * 10n ** 18n).account, minimum: 2n * 10n ** 18n } } });
    expect(chosen()).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "BNB" }));
    expect(chosen()).toBe(false);
    openWith(asks);
    expect(chosen()).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "BNB" }));
    expect(chosen()).toBe(false);
  });

  it("asks for enough to pay the link, less what is there already", () => {
    openWith(asks);
    flow({ network: BSC, deposits: here(0n) });
    expect(screen.getByText(/Send at least 25\.5\sUSDT to the address above/).textContent).toMatch(/that pays the link and the relayer’s fee/);
    expect(screen.queryByText(/the pool takes/)).toBeNull();
    cleanup();
    flow({ network: BSC, deposits: here(12n * 10n ** 18n) });
    expect(screen.getByText(/Send at least 13\.5\sUSDT more to the address above/)).toBeTruthy();
    // Depositing what is there could not pay it.
    expect(screen.queryByRole("button", { name: "Deposit" })).toBeNull();
    press("Not now");
    expect(screen.getByRole("button", { name: "Deposit" })).toBeTruthy();
    cleanup();
    openWith({ ...asks, amount: 5n * 10n ** 18n });
    flow({ network: BSC, deposits: here(0n) });
    expect(screen.getByText(/Send at least 10\sUSDT to the address above/).textContent).toMatch(/the pool takes 10\sUSDT or more/);
  });

  it("asks for nothing more once a deposit covers the link, or when this wallet made it", async () => {
    openWith(asks);
    flow({ network: BSC, approved: false, prepared: inShares, deposits: { ...holds(30n * 10n ** 18n, USDT.tokenId), ...here(0n) } });
    await screen.findByRole("heading", { name: "Not approved yet." });
    expect(screen.queryByText(/Send at least/)).toBeNull();
    cleanup();
    flow({ network: BSC, prepared: inShares, deposits: { ...holds(11n * 10n ** 18n, USDT.tokenId), ...here(0n) } });
    await screen.findByRole("heading", { name: "Approved by 0xbow." });
    expect(screen.getByText(/Send at least 25\.5\sUSDT to the address above/)).toBeTruthy();
    expect(request().textContent).toMatch(/under “More with this wallet”/);
    cleanup();
    const { paymentId, noteAddressHash, paymentPubKey } = (await secrets).at(3);
    openWith({ ...asks, paymentId, noteAddressHash, paymentPubKey });
    flow({ network: BSC, deposits: here(0n) });
    await within(request()).findByRole("heading", { name: "You made this link yourself." });
    expect(screen.queryByText(/pays the link/)).toBeNull();
  });

  it("registers a wallet that only ever received before it pays, at the request", async () => {
    openWith({ ...asks, tokenId: NATIVE, amount: 100_000_000_000_000n });
    flow({ network: BSC, deposits: holds(300_000_000_000_000n, NATIVE), prepared: { registers: true } });
    fireEvent.click(await screen.findByRole("button", { name: /^Pay 0\.0001\sBNB$/ }));
    const review = await within(request()).findByRole("group", { name: "Register this wallet first" });
    expect(review.textContent).toContain(ACCOUNT.address);
    expect(review.textContent).not.toContain(linkCode(asks));
    fireEvent.click(within(review).getByRole("button", { name: "Register this wallet" }));
    expect(await screen.findByRole("heading", { name: "This wallet is registered." })).toBeTruthy();
    expect(screen.queryByText("You paid this link.")).toBeNull();
    // The payment itself comes next.
    expect(within(request()).getByRole("button", { name: /^Pay 0\.0001\sBNB$/ })).toBeTruthy();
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
    // Sending it is next, not funding a wallet that needs no money.
    expect(leads()).toEqual(["Copy the link"]);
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

  it("asks for USDT on BNB Chain unless BNB is chosen, and the link says which", async () => {
    flow({ network: BSC, phase: "closed" });
    press("Make a payment link");
    type(/Amount to ask for, in USDT/, "25");
    press("Make the link");
    const link = await screen.findByLabelText<HTMLInputElement>("Your payment link");
    expect(readLink(new URL(link.value).hash)).toMatchObject({ ok: { amount: 25n * 10n ** 18n, network: "bsc", tokenId: USDT.tokenId } });
    expect(screen.getByRole("region", { name: "Payment link" }).textContent).toMatch(/You asked for\s*25\sUSDT/);

    press("Make another link");
    fireEvent.click(within(screen.getByRole("form", { name: "Make a payment link" })).getByRole("radio", { name: "BNB" }));
    type(/Amount to ask for, in BNB/, "0.02");
    press("Make the link");
    await waitFor(() => {
      const newest = readLink(new URL(screen.getAllByLabelText<HTMLInputElement>("Your payment link")[0]?.value ?? "").hash);
      expect(newest).toMatchObject({ ok: { amount: 20_000_000_000_000_000n, tokenId: NATIVE } });
    });
  });

  // The payer sends shares worth what was asked at that moment, and this device may know a slightly older rate.
  it("calls a USDT link paid when its shares are worth what was asked, give or take the interest", async () => {
    const usdtLink = { ...made, tokenId: USDT.tokenId, amount: "0x15af1d78b58c40000" } as const; // 25 USDT
    const paidWith = async (units: bigint): Promise<LinksSaved> => {
      const { noteAddressHash, noteSecret } = (await secrets).at(5);
      return { made: [usdtLink], received: [{ index: 5, hash: "0xf5", block: "0x15", note: { ...note("0x5c", units, USDT.tokenId), noteAddressHash, noteSecret } }] };
    };
    const exact = (25n * 10n ** 18n * 10n ** 18n) / RATE;
    flow({ network: BSC, links: await paidWith((exact * 99_990n) / 100_000n) });
    expect(await screen.findByRole("heading", { name: /^24\.9975\sUSDT was paid to you inside the pool\.$/ })).toBeTruthy();
    expect(screen.queryByText(/asked for\./)).toBeNull();
    expect(screen.getByText(/^25\sUSDT, paid$/)).toBeTruthy();
    cleanup();
    flow({ network: BSC, links: await paidWith(exact / 2n) });
    expect(await screen.findByText(/paid 12\.5\sUSDT of the 25\sUSDT asked for/)).toBeTruthy();
    expect(screen.getByText(/^25\sUSDT, but 12\.5\sUSDT was paid$/)).toBeTruthy();
  });

  it("says so when less arrived than was asked for", async () => {
    flow({ links: await arrived(100_000_000_000_000n) });
    expect(await screen.findByText(/0\.0001\stest ETH of the 0\.0003\stest ETH asked for/)).toBeTruthy();
  });

  it("registers a new wallet on its own first, without the address the money is meant for, and keeps what was typed", async () => {
    const { priced } = flow({ links: await arrived(), prepared: { registers: true } });
    const TO = "0x00000000000000000000000000000000000000cd";
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw privately" }));
    type(/Send it to/, TO);
    type(/Amount to arrive/, "0.0001");
    press("See the fee");
    const review = await screen.findByRole("group", { name: "Register this wallet first" });
    expect(review.textContent).toContain(ACCOUNT.address);
    expect(review.textContent).not.toContain(TO);
    expect(review.textContent).toMatch(/at mostabout 0\.000013\stest ETH/);
    expect(screen.queryByRole("button", { name: /^Withdraw 0/ })).toBeNull();

    fireEvent.click(within(review).getByRole("button", { name: "Register this wallet" }));
    expect(await screen.findByRole("heading", { name: "This wallet is registered." })).toBeTruthy();
    expect(screen.getByText(/Then go on below\. Waiting longer also makes it harder to connect this step with the next one\.$/)).toBeTruthy();
    // Nothing of what was typed was in it, and all of it is still there.
    expect(priced).toHaveBeenLastCalledWith(0n, ACCOUNT.address, 0n);
    expect(screen.getByLabelText<HTMLInputElement>(/Send it to/).value).toBe(TO);
    expect(screen.getByLabelText<HTMLInputElement>(/Amount to arrive/).value).toBe("0.0001");
    const receipt = screen.getByRole("heading", { name: "This wallet was registered." }).closest("section");
    expect(receipt?.textContent).toContain(ACCOUNT.address);
    expect(screen.queryByText(/withdrawn privately|left the pool/)).toBeNull();

    press("See the fee");
    const second = await screen.findByRole("group", { name: "Check the withdrawal" });
    expect(second.textContent).toContain(TO);
    expect(second.textContent).toMatch(/your own address never appears/);
  });

  it("does not warn that a take-back would undo a withdrawal when the wallet was only registered", async () => {
    const registered = {
      deposit: "0xf5", spends: "0x5c", nullifier: "0x3", recipient: ACCOUNT.address, registers: true, amount: "0x0", fee: "0x1", change: note("0x5d", 290_000_000_000_000n),
      sentAt: 1, fromBlock: "0x1", fromTime: 1, outcome: "succeeded", withdrawn: WITHDRAWN,
    } as const satisfies Withdrawal;
    flow({ links: await arrived(), approved: false, saved: [registered] });
    fireEvent.click(await screen.findByRole("button", { name: "Take it out in public" }));
    expect(screen.queryByText(/undo your private/)).toBeNull();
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
