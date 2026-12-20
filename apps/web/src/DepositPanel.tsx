import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { formatEther, type Hex } from "viem";
import { ApprovalStatus } from "./ApprovalStatus";
import { readAmount } from "./amount";
import { Elapsed } from "./Elapsed";
import { clock, count } from "./format";
import { tunnel as appTunnel, type Tunnel } from "./net/tunnel";
import { useApprovalChecks } from "./useApprovalChecks";
import type { Approvals, Deposited } from "./wallet/approvals";
import { feeReserve, type AccountFacts, type Deposits, type Problem, type Receipt, type SentTransaction, type Step } from "./wallet/deposits";
import type { OpenWallet } from "./wallet/keys";

const COIN = "test ETH";
const eth = (wei: bigint) => `${formatEther(wei)}\u00a0${COIN}`;

type Props = { wallet: OpenWallet; onLock: () => void; via?: Pick<Tunnel, "state" | "subscribe"> };

export function DepositPanel({ wallet, onLock, via = appTunnel }: Props) {
  const [parts, setParts] = useState<{ deposits: Deposits; approvals: Approvals } | "missing">();

  useEffect(() => {
    let left = false;
    Promise.all([import("./wallet/sepoliaDeposits"), import("./wallet/sepoliaApprovals")]).then(
      ([{ sepoliaDeposits }, { sepoliaApprovals }]) => {
        if (!left) setParts({ deposits: sepoliaDeposits(wallet), approvals: sepoliaApprovals() });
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
          On Sepolia, a test network. Test ETH is free and worth nothing, so you can try the whole
          deposit without risking money.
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
        <DepositFlow {...parts} via={via}>
          <KeepSafe phrase={wallet.phrase} onLock={onLock} />
        </DepositFlow>
      )}
    </section>
  );
}

type FlowProps = { deposits: Deposits; approvals: Approvals; via: Pick<Tunnel, "state" | "subscribe">; children?: ReactNode };

/** The deposit itself, for a wallet that is open. The children wait until nothing is being sent. */
export function DepositFlow({ deposits, approvals, via, children }: FlowProps) {
  const state = useSyncExternalStore(deposits.subscribe, () => deposits.state);
  const open = useSyncExternalStore(via.subscribe, () => via.state.phase === "open");
  const { account, working, problem, transactions, receipts } = state;

  useEffect(() => {
    void (open ? deposits.refresh() : deposits.load());
  }, [open, deposits]);

  const unsettled = transactions.find((tx) => !tx.outcome);
  const made = transactions.flatMap(({ hash, note, outcome }): Made[] =>
    note && outcome === "succeeded"
      ? [{ hash, note, takenBack: transactions.find((tx) => tx.takesBack === hash && tx.outcome === "succeeded")?.hash }]
      : [],
  );
  const inPool = made.filter(({ takenBack }) => !takenBack);
  useApprovalChecks(approvals, inPool, open && !working);
  const trouble = problem && { ...PROBLEMS[problem], ...(state.task === "take-back" && TAKE_BACK_PROBLEMS[problem]) };
  const keysDone = transactions.some((tx) => tx.purpose === "viewing-key" && tx.outcome === "succeeded");
  return (
    <>
      <div role="status" className="progress">
        {working && (
          <>
            <h3>{STEPS[working.step]}</h3>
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
        onTakeBack={open && !working && !unsettled ? (hash) => void deposits.takeBack(hash) : undefined}
      />
      {!open && !working && <p>Open the tunnel to read your balance and deposit. Nothing is sent while it is closed.</p>}
      {open && !working && unsettled && (
        <div>
          {!problem && <p>{WAITING_FOR[unsettled.purpose]} was sent, but there is no receipt yet.</p>}
          <button type="button" onClick={() => void deposits.settle()}>
            Check again
          </button>
        </div>
      )}
      {open && !working && !unsettled && (
        <>
          <Balance account={account} reading={state.reading} failed={state.accountFailed} onRead={() => void deposits.refresh()} />
          {account && <Amount account={account} keysDone={keysDone} onDeposit={(value) => void deposits.deposit(value)} />}
        </>
      )}
      {!working && children}
    </>
  );
}

const STEPS: Record<Step, string> = {
  checking: "Checking your pool keys…",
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

type Made = Deposited & { takenBack: Hex | undefined };
type ReceiptsProps = {
  made: readonly Made[];
  receipts: ReadonlyMap<Hex, Receipt>;
  approvals: Approvals;
  open: boolean;
  onCheck: () => void;
  /** Missing while nothing new may be sent. */
  onTakeBack: ((deposit: Hex) => void) | undefined;
};

function Receipts({ made, receipts, approvals, open, onCheck, onTakeBack }: ReceiptsProps) {
  return [...made].reverse().map(({ hash, note, takenBack }) => {
    const receipt = receipts.get(takenBack ?? hash);
    const amount = takenBack ? receipt?.returned : receipt?.deposited;
    const title = takenBack
      ? `${amount ? eth(amount.value) : "A deposit"} is back at your address.`
      : amount
        ? `${eth(amount.value)} is in the pool.`
        : "A deposit from this wallet";
    return (
      <article key={hash} className="receipt">
        <h3>{title}</h3>
        {receipt ? (
          <>
            <dl className="facts">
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
        {!takenBack && <ApprovalStatus hash={hash} approvals={approvals} open={open} onCheck={onCheck} />}
        {!takenBack && onTakeBack && (
          <TakeBack
            amount={eth(BigInt(note.value))}
            onConfirm={() => {
              onTakeBack(hash);
            }}
          />
        )}
      </article>
    );
  });
}

function TakeBack({ amount, onConfirm }: { amount: string; onConfirm: () => void }) {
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
          Take this deposit back
        </button>
      </div>
    );
  }
  return (
    <div className="take-back" role="group" aria-label="Take this deposit back">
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
