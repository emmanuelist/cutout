import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Hex } from "viem";
import { ApprovalStatus } from "./ApprovalStatus";
import { readAmount } from "./amount";
import { Elapsed } from "./Elapsed";
import { clock, count } from "./format";
import { NetworkProvider, useNetwork } from "./network";
import { BSC, NETWORKS, type Network } from "./wallet/networks";
import { tunnel as appTunnel, type Tunnel } from "./net/tunnel";
import { useApprovalChecks } from "./useApprovalChecks";
import type { Approvals, Deposited } from "./wallet/approvals";
import { feeReserve, type AccountFacts, type Deposits, type Problem, type Receipt, type SentTransaction, type Step, type Task } from "./wallet/deposits";
import type { PendingNote } from "./sdk";
import type { OpenWallet } from "./wallet/keys";
import { remaining, type Withdrawals } from "./wallet/withdrawals";
import { FindNotes } from "./FindNotes";
import { GetPaid } from "./GetPaid";
import { Journey, LedgerGroup, type Stop } from "./Journey";
import { Fee } from "./Fee";
import { openedLink, useOpenedLink } from "./openedLink";
import { PasteLink, Pay, type Holding } from "./Pay";
import { unitWhole } from "./Unit";
import { Proof } from "./Proof";
import { NoReceipt, ReceiptSource, type ReceiptRead } from "./NoReceipt";
import { Send, SentReceipts } from "./Send";
import { useLinkChecks } from "./useLinkChecks";
import type { Links } from "./wallet/links";
import type { Found, Recovery } from "./wallet/recovery";
import { Withdraw, WithdrawalReceipts } from "./Withdraw";

type Parts = { deposits: Deposits; approvals: Approvals; withdrawals: Withdrawals; recovery: Recovery; links: Links };
type Props = { wallet: OpenWallet; onLock: () => void; via?: Pick<Tunnel, "state" | "subscribe">; ledger?: ReactNode };

// The choice is kept sealed with the wallet, like everything else this device remembers about it.
const CHOICE = "network";

export function DepositPanel({ wallet, onLock, via = appTunnel, ledger }: Props) {
  const phase = useSyncExternalStore(via.subscribe, () => via.state.phase);
  // A payment link says which network it is for, so the wallet opens there.
  const [network, setNetwork] = useState<Network | undefined>(() => {
    const read = openedLink.state;
    return read && "ok" in read ? NETWORKS[read.ok.network] : undefined;
  });
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  // One set per network for the life of the page, so switching back finds work where it was left.
  const [made] = useState(() => new Map<Network["key"], Parts>());
  const [, setLoads] = useState(0);
  const loaded = network && made.get(network.key);
  const parts = missing ? "missing" : loaded;

  useEffect(() => {
    let left = false;
    const start = (key?: Network["key"] | null) => {
      if (!left) setNetwork((chosen) => chosen ?? (key && key in NETWORKS ? NETWORKS[key] : BSC));
    };
    wallet.storage.get<Network["key"]>(CHOICE).then(start, () => {
      start();
    });
    return () => {
      left = true;
    };
  }, [wallet]);

  useEffect(() => {
    if (!network || made.has(network.key)) return;
    let left = false;
    Promise.all([
      import("./wallet/networkDeposits"),
      import("./wallet/networkApprovals"),
      import("./wallet/networkWithdrawals"),
      import("./wallet/networkRecovery"),
      import("./wallet/networkLinks"),
    ]).then(
      ([{ depositsOn }, { approvalsOn }, { withdrawalsOn }, { recoveryOn }, { linksOn }]) => {
        const approvals = approvalsOn(network);
        const fresh = {
          deposits: depositsOn(network, wallet),
          approvals,
          withdrawals: withdrawalsOn(network, wallet, approvals),
          recovery: recoveryOn(network, wallet),
          links: linksOn(network, wallet),
        };
        made.set(network.key, fresh);
        if (!left) setLoads((n) => n + 1);
      },
      () => {
        if (!left) setMissing(true);
      },
    );
    return () => {
      left = true;
    };
  }, [wallet, network, made]);

  const choose = (key: Network["key"]) => {
    setNetwork(NETWORKS[key]);
    void wallet.storage.set(CHOICE, key).catch(() => undefined);
  };

  const choice = network && (
    <NetworkProvider value={network}>
      <NetworkChoice chosen={network.key} disabled={busy} onChoose={choose} />
    </NetworkProvider>
  );
  const address = <Address address={wallet.address} network={network} />;
  if (network && parts && parts !== "missing") {
    return (
      <NetworkProvider value={network}>
        <DepositFlow key={network.key} {...parts} address={wallet.address} via={via} onNetwork={choose} onBusy={setBusy} choice={choice} shown={address} ledger={ledger}>
          <KeepSafe phrase={wallet.phrase} onLock={onLock} />
        </DepositFlow>
      </NetworkProvider>
    );
  }
  return (
    <Journey
      now="fund"
      tunnel={phase}
      title="Fund your address"
      ledger={ledger}
      step={
        <>
          {choice}
          {address}
          {parts === "missing" ? (
            <p role="alert" className="bad">
              Part of the app did not download. Check your connection and reload the page.
            </p>
          ) : (
            <p role="status">Getting the deposit code…</p>
          )}
        </>
      }
    />
  );
}

type ChoiceProps = { chosen: Network["key"]; disabled: boolean; onChoose: (key: Network["key"]) => void };

/** Real BNB, or free test coins to try it first. Locked while the wallet is at work. */
function NetworkChoice({ chosen, disabled, onChoose }: ChoiceProps) {
  const { network } = useNetwork();
  return (
    <>
      <fieldset className="networks" disabled={disabled}>
        <legend>Network</legend>
        {(["bsc", "sepolia"] as const).map((key) => (
          <label key={key}>
            <input
              type="radio"
              name="network"
              value={key}
              checked={chosen === key}
              onChange={() => {
                onChoose(key);
              }}
            />
            {NETWORKS[key].testnet ? `${NETWORKS[key].name}, a test network` : NETWORKS[key].name}
          </label>
        ))}
      </fieldset>
      <p>
        {network.testnet
          ? "On Sepolia, a test network. Test ETH is free and worth nothing, so you can try a deposit and a private withdrawal without risking money."
          : "On BNB Chain, with real BNB. A deposit is public; the private withdrawal is what Cutout hides. To try it for free first, choose Sepolia."}
        {disabled && " The network can be changed once nothing is being sent."}
      </p>
    </>
  );
}

type FlowProps = Parts & {
  address: string;
  via: Pick<Tunnel, "state" | "subscribe">;
  /** Asks for another network, because an opened payment link is for that one. */
  onNetwork: (key: Network["key"]) => void;
  /** Told whenever something starts or stops being sent. */
  onBusy?: (busy: boolean) => void;
  /** The network choice, shown while there is nothing in the pool yet. */
  choice?: ReactNode;
  /** The deposit address, with its copy button. */
  shown?: ReactNode;
  /** What the page adds to the ledger, such as the tunnel's facts. */
  ledger?: ReactNode;
  children?: ReactNode;
};

/** The deposit itself, for a wallet that is open. The children wait until nothing is being sent. */
export function DepositFlow({ deposits, approvals, withdrawals, recovery, links, address, via, onNetwork, onBusy, choice, shown, ledger, children }: FlowProps) {
  const { amount: eth, say } = useNetwork();
  const state = useSyncExternalStore(deposits.subscribe, () => deposits.state);
  const phase = useSyncExternalStore(via.subscribe, () => via.state.phase);
  const open = phase === "open";
  const { answers } = useSyncExternalStore(approvals.subscribe, () => approvals.state);
  const out = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const search = useSyncExternalStore(recovery.subscribe, () => recovery.state);
  const paid = useSyncExternalStore(links.subscribe, () => links.state);
  const asked = useOpenedLink();
  // How many withdrawals there were when this wallet was registered: the next one makes that old news.
  const [registeredAt, setRegisteredAt] = useState<number>();
  const [pasting, setPasting] = useState(false);
  const { account, problem, transactions, receipts } = state;
  const working = state.working;
  const busy = working !== undefined || out.working !== undefined || search.working !== undefined || paid.working?.step === "all";
  useEffect(() => {
    onBusy?.(busy);
  }, [busy, onBusy]);
  // This replaces the "getting the code" step, or another network's, and any focus inside it is lost.
  useEffect(() => {
    if (document.activeElement === document.body) document.getElementById("wallet-title")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    void (open ? deposits.refresh() : deposits.load());
  }, [open, deposits]);
  useEffect(() => {
    void recovery.load();
    links.load().catch(() => undefined);
  }, [recovery, links]);
  useEffect(() => {
    void withdrawals.load().then(() => (open ? withdrawals.settle() : undefined));
  }, [open, withdrawals]);

  const unsettled = transactions.find((tx) => !tx.outcome);
  const takenBack = (hash: Hex) => transactions.find((tx) => tx.takesBack === hash && tx.outcome === "succeeded")?.hash;
  const made = transactions.flatMap(({ hash, note, outcome }): Made[] =>
    note && outcome === "succeeded" ? [{ hash, note, takenBack: takenBack(hash) }] : [],
  );
  // Money that was paid to a link, or found with the phrase, unless this device's own records have it already.
  const known = new Set([
    ...made.map(({ note }) => BigInt(note.commitment)),
    ...out.withdrawals.map(({ change }) => BigInt(change.commitment)),
  ]);
  const elsewhere = [
    ...(search.last?.found ?? []),
    ...paid.received.map(({ index, hash, block, note }) => {
      const link = paid.made.find((one) => one.index === index);
      return { kind: "payment" as const, hash, block, note, asked: link && BigInt(link.amount) };
    }),
  ];
  for (const found of elsewhere) {
    const commitment = BigInt(found.note.commitment);
    if (known.has(commitment)) continue;
    known.add(commitment);
    made.push({ hash: found.hash, note: found.note, takenBack: takenBack(found.hash), found });
  }
  const inPool = made.filter(({ takenBack }) => !takenBack);
  useApprovalChecks(approvals, inPool, open && !busy);
  useLinkChecks(links, open && !busy);
  const trouble = problem && { ...PROBLEMS[problem], ...TASK_PROBLEMS[state.task]?.[problem] };
  const paidTo = transactions.flatMap(({ sends, outcome }) => (sends && (!outcome || outcome === "succeeded") ? [sends.to] : []));
  const withdrewTo = out.withdrawals.flatMap(({ recipient, pays, outcome }) => (!pays && (!outcome || outcome === "succeeded") ? [recipient] : []));
  const keysDone = transactions.some((tx) => tx.purpose === "viewing-key" && tx.outcome === "succeeded");

  // Where the money is decides the step: in the pool and approved, in the pool, out, or not in yet.
  const holding = inPool.filter(({ note }) => BigInt(remaining(note, out.withdrawals).note.value) > 0n);
  const finished = made.filter((one) => !holding.includes(one));
  const funded = account !== undefined && account.balance > feeReserve(account, keysDone) + account.minimum;
  const now: Stop =
    holding.some(({ hash }) => answers.get(hash)?.approved === true)
      ? "withdraw"
      : holding.length > 0
        ? "approval"
        : working && state.task === "deposit"
          ? "deposit"
          : made.length > 0
            ? "received"
            : funded
              ? "deposit"
              : "fund";
  const early = now === "fund" || now === "deposit";
  // Only when nothing left privately: a take-back after a partial private withdrawal still had both.
  const withdrewPrivately = (deposit: Hex) => out.withdrawals.some((one) => one.deposit === deposit && one.outcome === "succeeded");
  const tookBack = now === "received" && finished.every(({ hash, takenBack }) => takenBack !== undefined && !withdrewPrivately(hash));
  const paidIn = made.length > 0 && made.every(({ found }) => found?.kind === "payment");

  // A registration that stopped half-way comes first: the rest of the step waits until it is done or put away.
  const unregistered = state.task === "register" && problem !== undefined && !busy && !unsettled;
  const free = !busy && !unsettled && !state.offer && !unregistered;
  const holdings = holding.map((one): Holding => ({
    deposit: { hash: one.hash, note: one.note },
    held: BigInt(remaining(one.note, out.withdrawals).note.value),
    approved: answers.get(one.hash)?.approved === true,
  }));
  const register = () => {
    withdrawals.cancel();
    void deposits.register().then(() => {
      if (!deposits.state.problem) setRegisteredAt(withdrawals.state.withdrawals.length);
    });
  };
  const registered = registeredAt === out.withdrawals.length && !busy && !problem && !out.problem && !out.offer;

  const receiptsOf = (list: readonly Made[]) => (
    <Receipts
      made={list}
      receipts={receipts}
      read={{ reading: state.reading, failed: state.receiptsFailed, again: () => void deposits.refresh() }}
      approvals={approvals}
      open={open}
      onCheck={() => void approvals.check(inPool)}
      withdrawals={withdrawals}
      address={address}
      paidTo={paidTo}
      busy={!free}
      second={pasting || (asked !== undefined && "ok" in asked)}
      onRegister={register}
      onTakeBack={(hash, left, found) => void deposits.takeBack(hash, left, found)}
    />
  );
  const balance = open && !busy && !unsettled && !out.offer && (
    <>
      <Balance account={account} reading={state.reading} failed={state.accountFailed} onRead={() => void deposits.refresh()} />
      {account && !state.offer && <Amount account={account} keysDone={keysDone} onDeposit={(value) => void deposits.deposit(value)} />}
    </>
  );
  const find = <FindNotes recovery={recovery} open={open} busy={busy || unsettled !== undefined} first={made.length === 0 && !funded && paid.made.length === 0} />;

  const getPaid = <GetPaid links={links} open={open} lead={now === "fund"} />;

  const step = (
    <>
      <Pay withdrawals={withdrawals} links={links} holdings={holdings} open={open} free={free} onNetwork={onNetwork} onRegister={register} />
      {early && choice}
      {early && shown}
      <div role="status" className="progress">
        {working && (
          <>
            <h3>{working.step === "checking" && state.task === "send" ? "Getting ready…" : STEPS[working.step]}</h3>
            <p>
              {working.step === "key-list"
                ? say("Keep this page open. The proof needs the pool’s public list of keys. It comes with the pool’s whole history, {history} on {chain}, so the first time can take minutes.")
                : working.step === "pool-record"
                  ? say("Keep this page open. {chain}’s free server no longer keeps this receipt, so Cutout looks for the transaction in the pool’s whole history, {history}. That can take minutes.")
                  : "Keep this page open. Each step crosses the mixnet, so this takes a minute or two."}{" "}
              <Elapsed since={working.startedAt} />
            </p>
          </>
        )}
        {!working && trouble && (
          <>
            <h3 className="bad">{say(trouble.title)}</h3>
            <p>{say(trouble.help)}</p>
          </>
        )}
        {registered && (
          <>
            <h3>This wallet is registered.</h3>
            <p>It can take a few minutes until 0xbow’s list of keys has it. Then go on from here.</p>
          </>
        )}
      </div>
      <p role="status" className="hidden">
        {paid.arrived && `${eth(BigInt(paid.arrived.note.value))} was paid to you inside the pool.`}
      </p>
      {!open && !working && (
        <div className="closed">
          <p>Open the tunnel to {early ? "read your balance and deposit" : "go on"}. Nothing is sent while it is closed.</p>
          <button type="button" className="quiet" onClick={goToTunnel}>
            Go to the tunnel
          </button>
        </div>
      )}
      {open && !working && unsettled && (
        <div>
          {!problem && <p>{WAITING_FOR[unsettled.purpose]} was sent, but there is no receipt yet.</p>}
          <button
            type="button"
            onClick={() => {
              // Registering takes two transactions, so finding the first one's receipt is not the end of it.
              if (state.task === "register") register();
              else void deposits.settle();
            }}
          >
            Check again
          </button>
        </div>
      )}
      {open && unregistered && (
        <div className="actions">
          <button type="button" onClick={register}>
            Register this wallet
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              deposits.dismiss();
            }}
          >
            Not now
          </button>
        </div>
      )}
      {now === "approval" || now === "withdraw" ? receiptsOf(holding) : now === "received" ? receiptsOf(finished.slice(-1)) : balance}
      {now === "withdraw" && !asked && open && free && !out.offer && <PasteLink asking={pasting} onAsk={setPasting} />}
      {early && made.length === 0 && find}
      {/* Whoever came to pay is not asked to make a link of their own. */}
      {early && (!asked || paid.made.length > 0) && (
        <section className="or">
          <h3>Or get paid privately</h3>
          {getPaid}
        </section>
      )}
    </>
  );

  const behind = now === "received" ? finished.slice(0, -1) : finished;
  const tools = (
    <>
      {open && !unsettled && !out.offer && (
        <Send deposits={deposits} from={address} withdrewTo={withdrewTo} inPool={holding.length > 0} busy={busy} />
      )}
      {!busy && children}
    </>
  );
  const sent = transactions.some(({ sends, outcome }) => sends && outcome);
  return (
    <Journey
      now={now}
      tunnel={phase}
      tookBack={tookBack}
      paidIn={paidIn}
      title={TITLES[now]}
      step={step}
      ledger={
        <>
          {ledger}
          {(behind.length > 0 || sent) && (
            <LedgerGroup title="Behind you">
              {receiptsOf(behind)}
              <SentReceipts transactions={transactions} receipts={receipts} open={open} read={{ reading: state.reading, failed: state.receiptsFailed, again: () => void deposits.refresh() }} />
            </LedgerGroup>
          )}
          {!early && <LedgerGroup title="Get paid privately">{getPaid}</LedgerGroup>}
          <LedgerGroup title="Your wallet">
            {busy && <p>Locked until Cutout finishes what it is doing now.</p>}
            {!early && shown}
            {early ? (
              <>
                {made.length > 0 && find}
                {tools}
              </>
            )
            : (
              !busy && (
                <details className="ledger-more">
                  <summary>More with this wallet</summary>
                  {choice}
                  {balance}
                  {find}
                  {tools}
                </details>
              )
            )}
          </LedgerGroup>
        </>
      }
    />
  );
}


const TITLES: Record<Stop, string> = {
  wallet: "Your wallet",
  fund: "Fund your address",
  deposit: "Deposit into the pool",
  approval: "Wait for approval",
  withdraw: "Withdraw or pay privately",
  received: "Out of the pool",
};

/** Brings the tunnel's own control into view, where the cover traffic choice is offered too. */
function goToTunnel() {
  const control = document.querySelector<HTMLButtonElement>(".control button");
  control?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  control?.focus({ preventScroll: true });
}

const STEPS: Record<Step, string> = {
  checking: "Checking your pool keys…",
  pricing: "Working out the network fee…",
  send: "Sending the payment…",
  keys: "Registering your pool keys, 1 of 2…",
  "viewing-key": "Registering your pool keys, 2 of 2…",
  proving: "Making the proof on this device…",
  deposit: "Sending the deposit…",
  "key-list": "Getting the pool’s list of keys…",
  "take-back": "Taking the deposit back…",
  confirming: "Waiting for the receipt…",
  "pool-record": "Looking in the pool’s public record…",
};

const WAITING_FOR = {
  keys: "Your key registration",
  "viewing-key": "Your key registration",
  deposit: "Your deposit",
  "take-back": "Your request to take the deposit back",
  send: "Your payment",
} satisfies Record<SentTransaction["purpose"], string>;

const PROBLEMS: Record<Problem, { title: string; help: string }> = {
  unreachable: {
    title: "Nothing was deposited.",
    help: "{chain} did not answer through the tunnel, so Cutout stopped before sending the deposit. Try again; steps already done are not repeated.",
  },
  proof: {
    title: "The proof was not finished.",
    help: "Your device could not make the proof in time, so nothing was deposited. Close other tabs and try again.",
  },
  "list-unconfirmed": {
    title: "The list of keys was not confirmed.",
    help: "The list 0xbow sent does not match the one {chain} knows, or your key is not on it yet, so Cutout did not use it. Try again in a few minutes.",
  },
  "lacks-funds": {
    title: "Not enough {coin}.",
    help: "The balance does not cover the amount and the network fee. Deposit less, or add more {coin}.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "The network would not take the transaction, so nothing was deposited. Try again in a minute.",
  },
  "fee-rose": {
    title: "The network fee went up.",
    help: "It is now well above the one you agreed to, so nothing was sent. Ask for the fee again.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "{chain} reverted it, so nothing was deposited. Only the network fee was spent.",
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. You can deposit again.",
  },
  unconfirmed: {
    title: "No receipt yet.",
    help: "The transaction is signed and saved, and may already be on its way. Check again: Cutout sends the same signed transaction, and the network accepts it only once.",
  },
  mismatch: {
    title: "The receipt does not match.",
    help: "The transaction succeeded, but the pool did not record this deposit in it. Do not deposit again until you know why.",
  },
  "other-tab": {
    title: "Another tab is depositing.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
  unread: {
    title: "Cutout cannot tell whether it was accepted.",
    help: "It is in a block, but {chain}’s free server no longer keeps its receipt, and the address it went to runs code, which can turn a payment down. Check the balance there before you send again.",
  },
  unsaved: {
    title: "Nothing was sent.",
    help: "This browser would not save a record of the transaction, and Cutout does not send one it could lose. Free some storage and try again.",
  },
};

// What differs when the money was on its way out. It stays in the pool unless the chain says otherwise.
const TAKE_BACK_PROBLEMS: Partial<typeof PROBLEMS> = {
  unreachable: {
    title: "Your money is still in the pool.",
    help: "0xbow or {chain} did not answer through the tunnel, so nothing was sent. Try again.",
  },
  proof: {
    title: "The proof was not finished.",
    help: "Your device could not make the proof in time. Your money is still in the pool. Close other tabs and try again.",
  },
  "lacks-funds": {
    title: "Not enough {coin} for the network fee.",
    help: "Your money is still in the pool. Send a little {coin} to the address under “Your wallet”, then try again.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "The network would not take the transaction, so your money is still in the pool. Try again in a minute.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "{chain} reverted it, so your money is still in the pool. Only the network fee was spent. Try again.",
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Your money is still in the pool unless that one took it out.",
  },
  mismatch: {
    title: "The receipt does not match.",
    help: "The transaction succeeded, but the pool did not record this money as paid out. Compare your balance before trying again.",
  },
};

const SEND_PROBLEMS: Partial<typeof PROBLEMS> = {
  unreachable: {
    title: "Nothing was sent.",
    help: "{chain} did not answer through the tunnel, so your money is still at your address. Try again.",
  },
  "lacks-funds": {
    title: "Not enough {coin}.",
    help: "The balance does not cover the amount and the network fee, so nothing was sent. Enter less, or send everything.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "Nothing was sent. If the address is a contract, it may not accept {coin}. Check the address, then try again.",
  },
  reverted: {
    title: "The payment failed.",
    help: "{chain} reverted it, so your money is still at your address. Only the network fee was spent.",
  },
  replaced: {
    title: "The payment was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Read the balance before you send again.",
  },
  mismatch: {
    title: "The payment does not match.",
    help: "{chain} recorded a different amount or address from the one you confirmed. Do not send again until you know why.",
  },
  "other-tab": {
    title: "Another tab is sending.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
};

// Registering moves no money: it only lets the pool pay out to this wallet's key.
const REGISTER_PROBLEMS: Partial<typeof PROBLEMS> = {
  unreachable: {
    title: "The wallet was not registered.",
    help: "{chain} did not answer through the tunnel. Your money is still in the pool. Try again; steps already done are not repeated.",
  },
  "lacks-funds": {
    title: "Not enough {coin} for the network fee.",
    help: "Your money is still in the pool. Send a little {coin} to the address under “Your wallet”, then register again.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "The network would not take the transaction, so the wallet is not registered. Try again in a minute.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "{chain} reverted it, so the wallet is not registered. Only the network fee was spent.",
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Register again.",
  },
  "other-tab": {
    title: "Another tab is using this wallet.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
};

const TASK_PROBLEMS: Partial<Record<Task, Partial<typeof PROBLEMS>>> = {
  "take-back": TAKE_BACK_PROBLEMS,
  send: SEND_PROBLEMS,
  register: REGISTER_PROBLEMS,
};

function Address({ address, network }: { address: string; network: Network | undefined }) {
  const [copied, setCopied] = useState<"yes" | "no">();
  return (
    <div className="address">
      <dl className="facts">
        <div>
          <dt>{network ? `Your deposit address, on ${network.name}` : "Your deposit address"}</dt>
          <dd>{address}</dd>
        </div>
      </dl>
      <button
        type="button"
        className="quiet"
        onClick={() => {
          navigator.clipboard.writeText(address).then(
            () => {
              setCopied("yes");
            },
            () => {
              setCopied("no");
            },
          );
        }}
      >
        {copied === "yes" ? "Copied" : "Copy"}
      </button>
      {copied === "no" && <p role="alert">This browser blocked copying. Select the address instead.</p>}
    </div>
  );
}

type BalanceProps = { account: AccountFacts | undefined; reading: boolean; failed: boolean; onRead: () => void };

function Balance({ account, reading, failed, onRead }: BalanceProps) {
  const { network, amount: eth } = useNetwork();
  return (
    <div className="address">
      <dl className="facts">
        <div>
          <dt>Balance, ready to deposit</dt>
          <dd aria-live="polite">
            {account && `${eth(account.balance)} at block ${count(account.block)}, ${clock(account.readAt)}`}
            {!account && (reading ? "Reading…" : "Not read yet.")}
          </dd>
        </div>
      </dl>
      <button type="button" className="quiet" disabled={reading} onClick={onRead}>
        {reading ? "Reading…" : "Read again"}
      </button>
      {failed && !reading && (
        <p role="alert" className="bad">
          {network.name} did not answer through the tunnel. Read it again, or close the tunnel and open it again.
        </p>
      )}
    </div>
  );
}

type AmountProps = { account: AccountFacts; keysDone: boolean; onDeposit: (value: bigint) => void };

function Amount({ account, keysDone, onDeposit }: AmountProps) {
  const { network, amount: eth } = useNetwork();
  const [text, setText] = useState(network.firstAmount);
  const [problem, setProblem] = useState<string>();
  const fee = feeReserve(account, keysDone);

  if (account.balance <= fee + account.minimum) {
    return network.testnet ? (
      <p>
        Send some test ETH to the address above, then read the balance again; 0.002 is plenty. Free
        faucets are listed on{" "}
        <a href="https://ethereum.org/developers/docs/networks/#sepolia" target="_blank" rel="noreferrer">
          ethereum.org
        </a>
        . That page and the faucet open outside the tunnel, so they can see your IP.
      </p>
    ) : (
      <p>
        Send at least {eth(account.minimum + fee)} to the address above, then read the balance again: the
        pool takes {eth(account.minimum)} or more, and the rest pays the network fees. Whoever sends it is
        linked to this address in public. Only the private withdrawal is hidden.
      </p>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const value = readAmount(text);
        if (value === undefined) setProblem(`Enter an amount like ${network.firstAmount}.`);
        else if (value < account.minimum) setProblem(`The pool takes ${eth(account.minimum)} or more.`);
        else if (value + fee > account.balance) {
          setProblem(`Keep ${eth(fee)} for network fees. The most you can deposit is ${eth(account.balance - fee)}.`);
        } else {
          setProblem(undefined);
          onDeposit(value);
        }
      }}
    >
      <label>
        Amount in {network.coin}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </label>
      {problem && (
        <p role="alert" className="bad">
          {problem}
        </p>
      )}
      <p>
        The deposit is public: anyone can see this address and the amount on {network.name}.
        {!keysDone && " The first deposit also registers your pool keys, so it sends three transactions."}
      </p>
      <button type="submit">Deposit</button>
    </form>
  );
}

/** Money this device did not deposit itself. `asked` is what the link it was paid to asked for. */
type Elsewhere = Pick<Found, "kind" | "block" | "note"> & { asked?: bigint | undefined };
type Made = Deposited & { takenBack: Hex | undefined; found?: Elsewhere };
type ReceiptsProps = {
  made: readonly Made[];
  receipts: ReadonlyMap<Hex, Receipt>;
  /** Whether receipts are being read now, and whether the last read went unanswered. */
  read: ReceiptRead;
  approvals: Approvals;
  open: boolean;
  onCheck: () => void;
  withdrawals: Withdrawals;
  address: string;
  /** Where this wallet's own address has sent money. */
  paidTo: readonly string[];
  /** Nothing new may be sent now. */
  busy: boolean;
  /** A payment link is open above, and paying it is what to do next. */
  second: boolean;
  onRegister: () => void;
  onTakeBack: (deposit: Hex, left: PendingNote | undefined, found: PendingNote | undefined) => void;
};

function Receipts({ made, receipts, read, approvals, open, onCheck, withdrawals, address, paidTo, busy, second, onRegister, onTakeBack }: ReceiptsProps) {
  const { amount: eth } = useNetwork();
  const out = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const { answers } = useSyncExternalStore(approvals.subscribe, () => approvals.state);
  // While a take-back is being confirmed, it is the receipt's only action.
  const [asking, setAsking] = useState<Hex>();
  return [...made].reverse().map(({ hash, note, takenBack, found }) => {
    const receipt = receipts.get(takenBack ?? hash);
    const { note: left, path } = remaining(note, out.withdrawals);
    const held = BigInt(left.value);
    const waiting = out.withdrawals.some((one) => one.deposit === hash && !one.outcome);
    const inPool = !takenBack && held > 0n;
    const wasPaid = found?.kind === "payment";
    const approved = answers.get(hash)?.approved;
    // A found note's figures come from the pool's history: asking for its receipt would name it.
    const amount = takenBack ? receipt?.returned : found ? { value: BigInt(note.value) } : receipt?.deposited;
    // The amount is the line's figure, raised on its own; the rest of the sentence follows it.
    const [sum, rest] = takenBack
      ? [amount ? eth(amount.value) : wasPaid ? "A payment" : "A deposit", wasPaid ? " is at your address." : " is back at your address."]
      : held === 0n
        ? [undefined, `This ${wasPaid ? "payment" : "deposit"} is ${path.some(({ pays }) => pays) ? "spent" : "withdrawn"}.`]
        : amount
          ? [eth(path.length > 0 ? held : amount.value), wasPaid && path.length === 0 ? " was paid to you inside the pool." : " is in the pool."]
          : [undefined, "A deposit from this wallet"];
    return (
      <article key={hash} className="receipt">
        <h3>
          {sum && <span className="sum">{unitWhole(sum)}</span>}
          {rest}
        </h3>
        {found?.asked !== undefined && found.asked !== BigInt(note.value) && (
          <p>
            This link was paid {eth(BigInt(note.value))} of the {eth(found.asked)} asked for.
          </p>
        )}
        {found && !takenBack ? (
          <Proof
            says={
              wasPaid
                ? "Found on this device in the pool’s public record, with a key only you have. Nobody was asked about it."
                : "Found with your recovery phrase in the pool’s public record, on this device. Nobody was asked about it."
            }
          >
            <dl className="facts">
              <div>
                <dt>{FOUND_IN[found.kind]}</dt>
                <dd>{count(BigInt(found.block))}</dd>
              </div>
              <div>
                <dt>Transaction</dt>
                <dd>{hash}</dd>
              </div>
            </dl>
          </Proof>
        ) : receipt ? (
          <Proof says={<ReceiptSource receipt={receipt} />}>
            <dl className="facts">
              {path.length > 0 && amount && !takenBack && (
                <div>
                  <dt>Deposited</dt>
                  <dd className="amount">{unitWhole(eth(amount.value))}</dd>
                </div>
              )}
              <div>
                <dt>In block</dt>
                <dd>{count(receipt.block)}</dd>
              </div>
              {receipt.fee !== undefined && (
                <div>
                  <dt>Network fee</dt>
                  <dd className="amount">
                    <Fee wei={receipt.fee} />
                  </dd>
                </div>
              )}
              <div>
                <dt>Transaction</dt>
                <dd>{takenBack ?? hash}</dd>
              </div>
            </dl>
          </Proof>
        ) : (
          <NoReceipt open={open} read={read} />
        )}
        <WithdrawalReceipts path={path} />
        {inPool && <ApprovalStatus hash={hash} approvals={approvals} open={open} wasPaid={wasPaid} onCheck={onCheck} />}
        {inPool && asking !== hash && (
          <Withdraw
            deposit={{ hash, note }}
            held={held}
            withdrawals={withdrawals}
            from={address}
            wasPaid={wasPaid}
            paidTo={paidTo}
            open={open}
            allowed={approved === true && !busy}
            second={second}
            onRegister={onRegister}
          />
        )}
        {/* For a payment this shows who paid, so it is only the way out when there is no private one. */}
        {inPool && open && !busy && !waiting && out.offer?.deposit !== hash && (!wasPaid || approved === false) && (
          <TakeBack
            wasPaid={wasPaid}
            asking={asking === hash}
            onAsk={(yes) => {
              setAsking(yes ? hash : undefined);
            }}
            amount={eth(held)}
            exposes={path.some(({ pays }) => !pays) || found?.kind === "change" ? "withdrawal" : path.length > 0 ? "payment" : undefined}
            onConfirm={() => {
              onTakeBack(hash, path.length > 0 ? left : undefined, found?.note);
            }}
          />
        )}
      </article>
    );
  });
}

const FOUND_IN: Record<Found["kind"], string> = {
  deposit: "Deposited in block",
  change: "Left by a private withdrawal or payment, in block",
  payment: "Paid in block",
};

type TakeBackProps = {
  /** It came through a payment link, so it goes out to this wallet and not back to whoever deposited it. */
  wasPaid: boolean;
  asking: boolean;
  onAsk: (asking: boolean) => void;
  amount: string;
  /** What was done privately with part of it. The pool would publish the note that links the two. */
  exposes: "withdrawal" | "payment" | undefined;
  onConfirm: () => void;
};

function TakeBack({ wasPaid, asking, onAsk: setAsking, amount, exposes, onConfirm }: TakeBackProps) {
  if (!asking) {
    return (
      <div className="actions">
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAsking(true);
          }}
        >
          {wasPaid ? "Take it out in public" : exposes ? "Take the rest back" : "Take this deposit back"}
        </button>
      </div>
    );
  }
  return (
    <div className="take-back" role="group" aria-label={wasPaid ? "Take it out in public" : "Take this deposit back"}>
      {exposes === "payment" && (
        <p>
          <strong className="bad">This would undo your private payment.</strong> The pool would publish a link
          between your address and that payment, and what is left shows how much you paid. To keep it private,
          withdraw the rest privately instead.
        </p>
      )}
      {exposes === "withdrawal" && (
        <p>
          <strong className="bad">This would undo your private withdrawal.</strong> The pool would
          publish a link between your deposit address and the address you withdrew to. To keep them
          apart, withdraw the rest privately instead.
        </p>
      )}
      {wasPaid ? (
        <p>
          The pool pays all {amount} to this wallet’s own address, whether or not the deposit it was paid from is
          approved. You pay the network fee, and the wallet is registered first if it is not yet. It is public, and it
          exposes whoever paid you: the pool publishes a link between your address and their deposit.
        </p>
      ) : (
        <p>
          The pool pays all {amount} back to your deposit address, whether or not 0xbow has approved it.
          You pay the network fee. It is public: anyone can see that this deposit went back to the address
          it came from.
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={onConfirm}>
          {wasPaid ? "Take out" : "Take back"} {amount}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAsking(false);
          }}
        >
          Keep it in the pool
        </button>
      </div>
    </div>
  );
}

function KeepSafe({ phrase, onLock }: { phrase: string; onLock: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <div className="actions">
        <button type="button" className="quiet" onClick={onLock}>
          Lock
        </button>
        <button
          type="button"
          className="quiet"
          aria-expanded={shown}
          onClick={() => {
            setShown(!shown);
          }}
        >
          {shown ? "Hide the recovery phrase" : "Show the recovery phrase"}
        </button>
      </div>
      {shown && (
        <ol className="words" aria-label="Recovery phrase">
          {phrase.split(" ").map((word, index) => (
            <li key={`${String(index)}${word}`}>{word}</li>
          ))}
        </ol>
      )}
    </>
  );
}
