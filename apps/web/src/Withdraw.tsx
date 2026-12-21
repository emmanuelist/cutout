import { useState, useSyncExternalStore } from "react";
import { isAddress, isAddressEqual, type Hex } from "viem";
import { readAmount } from "./amount";
import { Elapsed } from "./Elapsed";
import { Fee } from "./Fee";
import { count } from "./format";
import { Proof } from "./Proof";
import { unitWhole } from "./Unit";
import { useNetwork } from "./network";
import type { Deposited } from "./wallet/approvals";
import { isPoolAddress } from "./wallet/networks";
import type { Offer, Withdrawal, WithdrawProblem, Withdrawals, WithdrawStep } from "./wallet/withdrawals";

type Draft = { to: string; text: string; all: boolean };
const EMPTY: Draft = { to: "", text: "", all: false };

type Props = {
  deposit: Deposited;
  /** What is left of it in the pool. */
  held: bigint;
  withdrawals: Withdrawals;
  /** The address that made the deposit. */
  from: string;
  /** Where that address has sent money itself, in public. */
  paidTo: readonly string[];
  open: boolean;
  /** It is approved, and nothing else is being sent. */
  allowed: boolean;
};

/** Sends money from the pool to any address, with nothing onchain that points back to the deposit. */
export function Withdraw({ deposit, held, withdrawals, from, paidTo, open, allowed }: Props) {
  const { say } = useNetwork();
  const state = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const ours = state.deposit === deposit.hash;
  const working = ours ? state.working : undefined;
  const problem = ours && !working ? state.problem : undefined;
  const offer = ours ? state.offer : undefined;
  const waiting = state.withdrawals.some((one) => one.deposit === deposit.hash && !one.outcome);

  return (
    <>
      <div role="status" className="progress">
        {working && (
          <>
            <h4>{STEPS[working.step]}</h4>
            <p>
              {say(HELP[working.step] ?? "Keep this page open. Each step crosses the mixnet, so this takes a minute or two.")}{" "}
              <Elapsed since={working.startedAt} />
            </p>
          </>
        )}
        {problem && (
          <>
            <h4 className="bad">{say(PROBLEMS[problem].title)}</h4>
            <p>{say(PROBLEMS[problem].help)}</p>
          </>
        )}
      </div>
      {open && !state.working && waiting && (
        <div className="actions">
          {!problem && <p>A withdrawal was sent, but the pool has not recorded it yet.</p>}
          <button type="button" className="quiet" onClick={() => void withdrawals.settle()}>
            Look again
          </button>
        </div>
      )}
      {allowed && open && !waiting && offer && (
        <Review
          offer={offer}
          withdrawals={withdrawals}
          onConfirm={() => {
            void withdrawals.confirm().then(() => {
              if (withdrawals.state.problem) return;
              setAsking(false);
              setDraft(EMPTY);
            });
          }}
        />
      )}
      {allowed && open && !waiting && !offer && !asking && (
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              setAsking(true);
            }}
          >
            Withdraw privately
          </button>
        </div>
      )}
      {allowed && open && !waiting && !offer && asking && (
        <Ask
          held={held}
          from={from}
          paidTo={paidTo}
          draft={draft}
          onDraft={setDraft}
          onAsk={(amount, recipient) => void withdrawals.begin(deposit, amount, recipient)}
          onCancel={() => {
            withdrawals.cancel();
            setAsking(false);
          }}
        />
      )}
    </>
  );
}

type AskProps = {
  held: bigint;
  from: string;
  paidTo: readonly string[];
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onAsk: (amount: bigint | "all", recipient: Hex) => void;
  onCancel: () => void;
};

function Ask({ held, from, paidTo, draft, onDraft, onAsk, onCancel }: AskProps) {
  const { network, amount: eth } = useNetwork();
  const { to, text, all } = draft;
  const [problem, setProblem] = useState<string>();

  return (
    <form
      aria-label="Withdraw privately"
      onSubmit={(event) => {
        event.preventDefault();
        const recipient = to.trim();
        const amount = all ? "all" : readAmount(text);
        if (!isAddress(recipient)) setProblem("That is not a valid address. Copy it again: it starts with 0x and has 42 characters.");
        else if (isPoolAddress(network, recipient)) setProblem("That address belongs to the pool or to nobody, so the money would be lost.");
        else if (isAddress(from) && isAddressEqual(recipient, from)) {
          setProblem("You deposited from that address, so this would show that the two are linked. To get the money back there, take the deposit back instead.");
        } else if (paidTo.some((one) => one.toLowerCase() === recipient.toLowerCase())) {
          setProblem("Your deposit address has already sent money there in public, so anyone could connect the two. Use another address.");
        } else if (!amount) setProblem("Enter an amount like 0.0005.");
        else if (amount !== "all" && amount >= held) setProblem(`The pool holds ${eth(held)} for you, and the relayer’s fee comes out of it too. Enter less, or choose all of it.`);
        else {
          setProblem(undefined);
          onAsk(amount, recipient);
        }
      }}
    >
      <label>
        Send it to this address, on {network.name}
        <input
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="0x…"
          value={to}
          onChange={(event) => {
            onDraft({ ...draft, to: event.target.value });
          }}
        />
      </label>
      <label>
        Amount to arrive, in {network.coin}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={all}
          value={all ? "" : text}
          placeholder={all ? "Everything, less the fee" : "0.0005"}
          onChange={(event) => {
            onDraft({ ...draft, text: event.target.value });
          }}
        />
      </label>
      <label className="lighter">
        <input
          type="checkbox"
          checked={all}
          onChange={(event) => {
            onDraft({ ...draft, all: event.target.checked });
          }}
        />
        Withdraw all of it
        <small>A little may stay behind, because the fee can change before it is sent.</small>
      </label>
      {problem && (
        <p role="alert" className="bad">
          {problem}
        </p>
      )}
      <p>
        Anyone can see the address, the amount and the time, but not which deposit it came from. An
        amount unlike your deposit, and some time in between, make the two harder to match. So does an
        address that has never sent money to this wallet or received any from it.
      </p>
      <div className="actions">
        <button type="submit">See the fee</button>
        <button type="button" className="quiet" onClick={onCancel}>
          Not now
        </button>
      </div>
    </form>
  );
}

function Review({ offer, withdrawals, onConfirm }: { offer: Offer; withdrawals: Withdrawals; onConfirm: () => void }) {
  const { amount: eth } = useNetwork();
  const { note, amount, recipient, maxFee } = offer;
  return (
    <div className="take-back review" role="group" aria-label="Check the withdrawal">
      <h4>Check it before it is sent.</h4>
      <dl className="facts">
        <div className="arrives">
          <dt>Arrives</dt>
          <dd className="sum">{unitWhole(eth(amount))}</dd>
        </div>
        <div className="arrives">
          <dt>At</dt>
          <dd>{recipient}</dd>
        </div>
        <div>
          <dt>Relayer’s fee, at most</dt>
          <dd>
            <Fee wei={maxFee} />
          </dd>
        </div>
        <div>
          <dt>Stays in the pool, at least</dt>
          <dd>{eth(BigInt(note.value) - amount - maxFee)}</dd>
        </div>
      </dl>
      <p>
        0xbow’s relayer sends it and pays the network fee, so your own address never appears. Once sent,
        it cannot be undone.
      </p>
      <div className="actions">
        <button type="button" onClick={onConfirm}>
          Withdraw {eth(amount)}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            withdrawals.cancel();
          }}
        >
          Change it
        </button>
      </div>
    </div>
  );
}

/** Withdrawals the pool has recorded. Every figure here is from the chain, not from what we asked for. */
export function WithdrawalReceipts({ path }: { path: readonly Withdrawal[] }) {
  const { network, amount: eth } = useNetwork();
  return path.map(({ change, withdrawn }) =>
    withdrawn ? (
      <section key={change.commitment} className="withdrawn">
        <h4 className="approved">
          <span className="sum">{unitWhole(eth(BigInt(withdrawn.paid ? withdrawn.paid.received : withdrawn.total)))}</span>
          {withdrawn.paid ? " was withdrawn privately." : " left the pool privately."}
        </h4>
        <Proof says="Found on this device in the pool’s public log, read through Nym.">
          <dl className="facts">
          {withdrawn.paid && (
            <>
              <div>
                <dt>Sent to</dt>
                <dd>{withdrawn.paid.to}</dd>
              </div>
              <div>
                <dt>Relayer’s fee</dt>
                <dd>
                  <Fee wei={BigInt(withdrawn.paid.fee)} />
                </dd>
              </div>
            </>
          )}
          <div>
            <dt>In block</dt>
            <dd>{count(BigInt(withdrawn.block))}</dd>
          </div>
          <div>
            <dt>Transaction</dt>
            <dd>{withdrawn.hash}</dd>
          </div>
          </dl>
          <p>
            Asking {network.name} about this transaction would show that it is yours; so would opening it in a
            block explorer without Nym.
          </p>
        </Proof>
      </section>
    ) : null,
  );
}

const STEPS: Record<WithdrawStep, string> = {
  checking: "Checking your deposit…",
  approval: "Checking the approved list…",
  history: "Getting the pool’s history…",
  price: "Asking the relayer for its fee…",
  proving: "Making the proof on this device…",
  sending: "Handing it to the relayer…",
  confirming: "Looking for it in the pool’s log…",
};

const HELP: Partial<Record<WithdrawStep, string>> = {
  confirming:
    "Keep this page open. It is usually there within a minute. If the relayer’s answer was lost on the way, Cutout looks for five minutes, until it is sure either way.",
  history:
    "Keep this page open. The proof hides your deposit among all the others, so it needs the whole history, {history} on {chain}. On a slow line this can take ten minutes.",
};

const SAFE = "Your money is still in the pool.";
const PROBLEMS: Record<WithdrawProblem, { title: string; help: string }> = {
  unreachable: {
    title: "Nothing was sent.",
    help: `0xbow or {chain} did not answer through the tunnel. ${SAFE} Try again; what has already arrived is kept.`,
  },
  "list-unconfirmed": {
    title: "The pool’s history was not confirmed.",
    help: `What 0xbow sent does not match {chain}, or does not have your deposit yet, so Cutout did not use it. ${SAFE} Try again in a few minutes.`,
  },
  "not-approved": {
    title: "This deposit is not on the approved list.",
    help: `It may have been taken off. ${SAFE} You can still take it back to the address it came from.`,
  },
  proof: {
    title: "The proof was not finished.",
    help: `Your device could not make the proof in time, so nothing was sent. ${SAFE} Close other tabs and try again.`,
  },
  "files-missing": {
    title: "The proving files did not finish downloading.",
    help: `Every visit downloads them when the page loads, and this one did not finish, so nothing was sent. Fetching one now would tell this site when you withdraw. ${SAFE} Reload the page, wait a minute, then withdraw.`,
  },
  "too-much": {
    title: "That leaves too little for the fee.",
    help: `The relayer’s fee comes out of the same deposit. ${SAFE} Enter a smaller amount.`,
  },
  "fee-rose": {
    title: "The fee went up.",
    help: `Nothing was sent. ${SAFE} Check the new fee below, and confirm it if you agree.`,
  },
  unsaved: {
    title: "Nothing was sent.",
    help: `This browser would not save a record of the withdrawal, and Cutout does not send one it could lose. ${SAFE} Free some storage and try again.`,
  },
  "other-tab": {
    title: "Another tab is using this wallet.",
    help: "Wait for it to finish, or close it, then reload this page.",
  },
  "not-sent": {
    title: "Nothing was sent.",
    help: `The tunnel closed, or the relayer’s price ran out before the proof was ready. ${SAFE} Try again.`,
  },
  refused: {
    title: "The relayer refused it.",
    help: `It would not send this withdrawal. The pool’s lists may have just changed, or the address cannot receive money. ${SAFE} Try again in a minute.`,
  },
  unconfirmed: {
    title: "Not in the pool’s log yet.",
    help: "The relayer may still be sending it. Look again in a minute. It can only happen once, and only to the address you chose.",
  },
  lapsed: {
    title: "The withdrawal did not happen.",
    help: `The relayer’s price has run out and the pool has no record of it. ${SAFE} You can try again.`,
  },
  replaced: {
    title: "This money was already withdrawn.",
    help: "The pool recorded another withdrawal of the same money, so this one can no longer happen. It may have been made on another device with the same recovery phrase.",
  },
};
