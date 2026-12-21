import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Hex } from "viem";
import { ApprovalStatus } from "./ApprovalStatus";
import { readAmount } from "./amount";
import { Elapsed } from "./Elapsed";
import { clock, COIN, count, eth } from "./format";
import { tunnel as appTunnel, type Tunnel } from "./net/tunnel";
import { useApprovalChecks } from "./useApprovalChecks";
import type { Approvals, Deposited } from "./wallet/approvals";
import { feeReserve, type AccountFacts, type Deposits, type Problem, type Receipt, type SentTransaction, type Step } from "./wallet/deposits";
import type { PendingNote } from "./sdk";
import type { OpenWallet } from "./wallet/keys";
import { remaining, type Withdrawals } from "./wallet/withdrawals";
import { FindNotes } from "./FindNotes";
import { Send, SentReceipts } from "./Send";
import type { Found, Recovery } from "./wallet/recovery";
import { Withdraw, WithdrawalReceipts } from "./Withdraw";

type Parts = { deposits: Deposits; approvals: Approvals; withdrawals: Withdrawals; recovery: Recovery };
type Props = { wallet: OpenWallet; onLock: () => void; via?: Pick<Tunnel, "state" | "subscribe"> };

export function DepositPanel({ wallet, onLock, via = appTunnel }: Props) {
  const [parts, setParts] = useState<Parts | "missing">();

  useEffect(() => {
    let left = false;
    Promise.all([
      import("./wallet/sepoliaDeposits"),
      import("./wallet/sepoliaApprovals"),
      import("./wallet/sepoliaWithdrawals"),
      import("./wallet/sepoliaRecovery"),
    ]).then(
      ([{ sepoliaDeposits }, { sepoliaApprovals }, { sepoliaWithdrawals }, { sepoliaRecovery }]) => {
        if (left) return;
        const approvals = sepoliaApprovals();
        setParts({
          deposits: sepoliaDeposits(wallet),
          approvals,
          withdrawals: sepoliaWithdrawals(wallet, approvals),
          recovery: sepoliaRecovery(wallet),
        });
      },
      () => {
        if (!left) setParts("missing");
      },
    );
    return () => {
      left = true;
    };
  }, [wallet]);

  return (
    <section className="panel wallet" aria-labelledby="wallet-title">
      <div>
        <h2 id="wallet-title">Deposit</h2>
        <p>
          On Sepolia, a test network. Test ETH is free and worth nothing, so you can try a
          deposit and a private withdrawal without risking money.
        </p>
      </div>
      <Address address={wallet.address} />
      {!parts && <p role="status">Getting the deposit code…</p>}
      {parts === "missing" && (
        <p role="alert" className="bad">
          Part of the app did not download. Check your connection and reload the page.
        </p>
      )}
      {parts && parts !== "missing" && (
        <DepositFlow {...parts} address={wallet.address} via={via}>
          <KeepSafe phrase={wallet.phrase} onLock={onLock} />
        </DepositFlow>
      )}
    </section>
  );
}

type FlowProps = Parts & { address: string; via: Pick<Tunnel, "state" | "subscribe">; children?: ReactNode };

/** The deposit itself, for a wallet that is open. The children wait until nothing is being sent. */
export function DepositFlow({ deposits, approvals, withdrawals, recovery, address, via, children }: FlowProps) {
  const state = useSyncExternalStore(deposits.subscribe, () => deposits.state);
  const open = useSyncExternalStore(via.subscribe, () => via.state.phase === "open");
  const out = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const search = useSyncExternalStore(recovery.subscribe, () => recovery.state);
  const { account, problem, transactions, receipts } = state;
  const working = state.working;
  const busy = working !== undefined || out.working !== undefined || search.working !== undefined;

  useEffect(() => {
    void (open ? deposits.refresh() : deposits.load());
  }, [open, deposits]);
  useEffect(() => {
    void recovery.load();
  }, [recovery]);
  useEffect(() => {
    void withdrawals.load().then(() => (open ? withdrawals.settle() : undefined));
  }, [open, withdrawals]);

  const unsettled = transactions.find((tx) => !tx.outcome);
  const takenBack = (hash: Hex) => transactions.find((tx) => tx.takesBack === hash && tx.outcome === "succeeded")?.hash;
  const made = transactions.flatMap(({ hash, note, outcome }): Made[] =>
    note && outcome === "succeeded" ? [{ hash, note, takenBack: takenBack(hash) }] : [],
  );
  // Money found with the phrase that this device does not know already, from its own records.
  const known = new Set([
    ...made.map(({ note }) => BigInt(note.commitment)),
    ...out.withdrawals.map(({ change }) => BigInt(change.commitment)),
  ]);
  for (const found of search.last?.found ?? []) {
    if (!known.has(BigInt(found.note.commitment))) made.push({ hash: found.hash, note: found.note, takenBack: takenBack(found.hash), found });
  }
  const inPool = made.filter(({ takenBack }) => !takenBack);
  useApprovalChecks(approvals, inPool, open && !busy);
  const trouble = problem && { ...PROBLEMS[problem], ...(state.task === "take-back" && TAKE_BACK_PROBLEMS[problem]), ...(state.task === "send" && SEND_PROBLEMS[problem]) };
  const paidTo = transactions.flatMap(({ sends, outcome }) => (sends && (!outcome || outcome === "succeeded") ? [sends.to] : []));
  const withdrewTo = out.withdrawals.flatMap(({ recipient, outcome }) => (!outcome || outcome === "succeeded" ? [recipient] : []));
  const keysDone = transactions.some((tx) => tx.purpose === "viewing-key" && tx.outcome === "succeeded");
  return (
    <>
      <div role="status" className="progress">
        {working && (
          <>
            <h3>{working.step === "checking" && state.task === "send" ? "Getting ready…" : STEPS[working.step]}</h3>
            <p>
              {working.step === "key-list"
                ? "Keep this page open. The proof needs the pool’s public list of keys. It comes with the pool’s whole history, about 5 MB on Sepolia, so the first time can take ten minutes."
                : "Keep this page open. Each step crosses the mixnet, so this takes a minute or two."}{" "}
              <Elapsed since={working.startedAt} />
            </p>
          </>
        )}
        {!working && trouble && (
          <>
            <h3 className="bad">{trouble.title}</h3>
            <p>{trouble.help}</p>
          </>
        )}
      </div>
      <Receipts
        made={made}
        receipts={receipts}
        approvals={approvals}
        open={open}
        onCheck={() => void approvals.check(inPool)}
        withdrawals={withdrawals}
        address={address}
        paidTo={paidTo}
        busy={busy || unsettled !== undefined || state.offer !== undefined}
        onTakeBack={(hash, left, found) => void deposits.takeBack(hash, left, found)}
      />
      <SentReceipts transactions={transactions} receipts={receipts} open={open} />
      {!open && !working && <p>Open the tunnel to read your balance and deposit. Nothing is sent while it is closed.</p>}
      {open && !working && unsettled && (
        <div>
          {!problem && <p>{WAITING_FOR[unsettled.purpose]} was sent, but there is no receipt yet.</p>}
          <button type="button" onClick={() => void deposits.settle()}>
            Check again
          </button>
        </div>
      )}
      {open && !busy && !unsettled && !out.offer && (
        <>
          <Balance account={account} reading={state.reading} failed={state.accountFailed} onRead={() => void deposits.refresh()} />
          {account && !state.offer && (
            <Amount account={account} keysDone={keysDone} onDeposit={(value) => void deposits.deposit(value)} />
          )}
        </>
      )}
      <FindNotes recovery={recovery} open={open} busy={busy || unsettled !== undefined} first={made.length === 0} />
      {open && !unsettled && !out.offer && (
        <Send
          deposits={deposits}
          from={address}
          withdrewTo={withdrewTo}
          inPool={inPool.some(({ note }) => BigInt(remaining(note, out.withdrawals).note.value) > 0n)}
          busy={busy}
        />
      )}
      {!busy && children}
    </>
  );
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
    help: "Sepolia did not answer through the tunnel, so Cutout stopped before sending the deposit. Try again; steps already done are not repeated.",
  },
  proof: {
    title: "The proof was not finished.",
    help: "Your device could not make the proof in time, so nothing was deposited. Close other tabs and try again.",
  },
  "list-unconfirmed": {
    title: "The list of keys was not confirmed.",
    help: "The list 0xbow sent does not match the one Sepolia knows, or your key is not on it yet, so Cutout did not use it. Try again in a few minutes.",
  },
  "lacks-funds": {
    title: "Not enough test ETH.",
    help: "The balance does not cover the amount and the network fee. Deposit less, or add more test ETH.",
  },
  refused: {
    title: "Sepolia refused it.",
    help: "The network would not take the transaction, so nothing was deposited. Try again in a minute.",
  },
  "fee-rose": {
    title: "The network fee went up.",
    help: "It is now well above the one you agreed to, so nothing was sent. Ask for the fee again.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "Sepolia’s receipt says it was reverted, so nothing was deposited. Only the network fee was spent.",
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
  unsaved: {
    title: "Nothing was sent.",
    help: "This browser would not save a record of the transaction, and Cutout does not send one it could lose. Free some storage and try again.",
  },
};

// What differs when the money was on its way out. It stays in the pool unless the chain says otherwise.
const TAKE_BACK_PROBLEMS: Partial<typeof PROBLEMS> = {
  unreachable: {
    title: "Your deposit is still in the pool.",
    help: "0xbow or Sepolia did not answer through the tunnel, so nothing was sent. Try again.",
  },
  proof: {
    title: "The proof was not finished.",
    help: "Your device could not make the proof in time. Your deposit is still in the pool. Close other tabs and try again.",
  },
  "lacks-funds": {
    title: "Not enough test ETH for the network fee.",
    help: "Your deposit is still in the pool. Send a little test ETH to the address above, then try again.",
  },
  refused: {
    title: "Sepolia refused it.",
    help: "The network would not take the transaction, so your deposit is still in the pool. Try again in a minute.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "Sepolia’s receipt says it was reverted, so your deposit is still in the pool. Only the network fee was spent. Try again.",
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Your deposit is still in the pool unless that one took it back.",
  },
  mismatch: {
    title: "The receipt does not match.",
    help: "The transaction succeeded, but the pool did not record your deposit as paid back. Compare your balance before trying again.",
  },
};

const SEND_PROBLEMS: Partial<typeof PROBLEMS> = {
  unreachable: {
    title: "Nothing was sent.",
    help: "Sepolia did not answer through the tunnel, so your money is still at your address. Try again.",
  },
  "lacks-funds": {
    title: "Not enough test ETH.",
    help: "The balance does not cover the amount and the network fee, so nothing was sent. Enter less, or send everything.",
  },
  refused: {
    title: "Sepolia refused it.",
    help: "Nothing was sent. If the address is a contract, it may not accept test ETH. Check the address, then try again.",
  },
  reverted: {
    title: "The payment failed.",
    help: "Sepolia’s receipt says it was reverted, so your money is still at your address. Only the network fee was spent.",
  },
  replaced: {
    title: "The payment was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Read the balance before you send again.",
  },
  mismatch: {
    title: "The payment does not match.",
    help: "Sepolia recorded a different amount or address from the one you confirmed. Do not send again until you know why.",
  },
  "other-tab": {
    title: "Another tab is sending.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
};

function Address({ address }: { address: string }) {
  const [copied, setCopied] = useState<"yes" | "no">();
  return (
    <div className="address">
      <dl className="facts">
        <div>
          <dt>Your deposit address, on Sepolia</dt>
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
          Sepolia did not answer through the tunnel. Read it again, or close the tunnel and open it again.
        </p>
      )}
    </div>
  );
}

type AmountProps = { account: AccountFacts; keysDone: boolean; onDeposit: (value: bigint) => void };

function Amount({ account, keysDone, onDeposit }: AmountProps) {
  const [text, setText] = useState("0.001");
  const [problem, setProblem] = useState<string>();
  const fee = feeReserve(account, keysDone);

  if (account.balance <= fee + account.minimum) {
    return (
      <p>
        Send some test ETH to the address above, then read the balance again; 0.002 is plenty. Free
        faucets are listed on{" "}
        <a href="https://ethereum.org/developers/docs/networks/#sepolia" target="_blank" rel="noreferrer">
          ethereum.org
        </a>
        . That page and the faucet open outside the tunnel, so they can see your IP.
      </p>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const value = readAmount(text);
        if (value === undefined) setProblem("Enter an amount like 0.001.");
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
        Amount in {COIN}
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
        The deposit is public: anyone can see this address and the amount on Sepolia.
        {!keysDone && " The first deposit also registers your pool keys, so it sends three transactions."}
      </p>
      <button type="submit">Deposit</button>
    </form>
  );
}

type Made = Deposited & { takenBack: Hex | undefined; found?: Found };
type ReceiptsProps = {
  made: readonly Made[];
  receipts: ReadonlyMap<Hex, Receipt>;
  approvals: Approvals;
  open: boolean;
  onCheck: () => void;
  withdrawals: Withdrawals;
  address: string;
  /** Where this wallet's own address has sent money. */
  paidTo: readonly string[];
  /** Nothing new may be sent now. */
  busy: boolean;
  onTakeBack: (deposit: Hex, left: PendingNote | undefined, found: PendingNote | undefined) => void;
};

function Receipts({ made, receipts, approvals, open, onCheck, withdrawals, address, paidTo, busy, onTakeBack }: ReceiptsProps) {
  const out = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const { answers } = useSyncExternalStore(approvals.subscribe, () => approvals.state);
  return [...made].reverse().map(({ hash, note, takenBack, found }) => {
    const receipt = receipts.get(takenBack ?? hash);
    const { note: left, path } = remaining(note, out.withdrawals);
    const held = BigInt(left.value);
    const waiting = out.withdrawals.some((one) => one.deposit === hash && !one.outcome);
    const inPool = !takenBack && held > 0n;
    // A found note's figures come from the pool's history: asking for its receipt would name it.
    const amount = takenBack ? receipt?.returned : found ? { value: BigInt(note.value) } : receipt?.deposited;
    const title = takenBack
      ? `${amount ? eth(amount.value) : "A deposit"} is back at your address.`
      : held === 0n
        ? "This deposit is withdrawn."
        : amount
          ? `${eth(path.length > 0 ? held : amount.value)} is in the pool.`
          : "A deposit from this wallet";
    return (
      <article key={hash} className="receipt">
        <h3>{title}</h3>
        {found && !takenBack ? (
          <>
            <dl className="facts">
              <div>
                <dt>{found.kind === "change" ? "Left by a private withdrawal, in block" : "Deposited in block"}</dt>
                <dd>{count(BigInt(found.block))}</dd>
              </div>
              <div>
                <dt>Transaction</dt>
                <dd>{hash}</dd>
              </div>
            </dl>
            <p>Found with your recovery phrase in the pool’s public record, on this device. Nobody was asked about it.</p>
          </>
        ) : receipt ? (
          <>
            <dl className="facts">
              {path.length > 0 && amount && !takenBack && (
                <div>
                  <dt>Deposited</dt>
                  <dd>{eth(amount.value)}</dd>
                </div>
              )}
              <div>
                <dt>In block</dt>
                <dd>{count(receipt.block)}</dd>
              </div>
              <div>
                <dt>Network fee</dt>
                <dd>{eth(receipt.fee)}</dd>
              </div>
              <div>
                <dt>Transaction</dt>
                <dd>{takenBack ?? hash}</dd>
              </div>
            </dl>
            <p>Read from Sepolia’s own receipt, through Nym.</p>
          </>
        ) : (
          <p>{open ? "Reading its receipt from Sepolia…" : "Open the tunnel to read its receipt from Sepolia."}</p>
        )}
        <WithdrawalReceipts path={path} />
        {inPool && <ApprovalStatus hash={hash} approvals={approvals} open={open} onCheck={onCheck} />}
        {inPool && (
          <Withdraw
            deposit={{ hash, note }}
            held={held}
            withdrawals={withdrawals}
            from={address}
            paidTo={paidTo}
            open={open}
            allowed={answers.get(hash)?.approved === true && !busy}
          />
        )}
        {inPool && open && !busy && !waiting && out.offer?.deposit !== hash && (
          <TakeBack
            amount={eth(held)}
            exposes={path.length > 0 || found?.kind === "change"}
            onConfirm={() => {
              onTakeBack(hash, path.length > 0 ? left : undefined, found?.note);
            }}
          />
        )}
      </article>
    );
  });
}

type TakeBackProps = {
  amount: string;
  /** Part of it was withdrawn privately, and the pool would publish the note that links the two. */
  exposes: boolean;
  onConfirm: () => void;
};

function TakeBack({ amount, exposes, onConfirm }: TakeBackProps) {
  const [asking, setAsking] = useState(false);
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
          {exposes ? "Take the rest back" : "Take this deposit back"}
        </button>
      </div>
    );
  }
  return (
    <div className="take-back" role="group" aria-label="Take this deposit back">
      {exposes && (
        <p>
          <strong className="bad">This would undo your private withdrawal.</strong> The pool would
          publish a link between your deposit address and the address you withdrew to. To keep them
          apart, withdraw the rest privately instead.
        </p>
      )}
      <p>
        The pool pays all {amount} back to your deposit address, whether or not 0xbow has approved it.
        You pay the network fee. It is public: anyone can see that this deposit went back to the address
        it came from.
      </p>
      <div className="actions">
        <button type="button" onClick={onConfirm}>
          Take back {amount}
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
