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
import { linkCode } from "./wallet/paymentLink";
import type { Offer, Withdrawal, Withdrawals } from "./wallet/withdrawals";
import { HELP, PROBLEMS, STEPS } from "./withdrawWords";

type Draft = { to: string; text: string; all: boolean };
const EMPTY: Draft = { to: "", text: "", all: false };

type Props = {
  deposit: Deposited;
  /** What is left of it in the pool. */
  held: bigint;
  withdrawals: Withdrawals;
  /** This wallet's own address. */
  from: string;
  /** The money came through a payment link, so nothing public ties it to that address. */
  wasPaid: boolean;
  /** Where that address has sent money itself, in public. */
  paidTo: readonly string[];
  open: boolean;
  /** It is approved, and nothing else is being sent. */
  allowed: boolean;
  /** Something above it is what to do next, such as paying a link. */
  second: boolean;
  onRegister: () => void;
};

/** Sends money from the pool to any address, with nothing onchain that points back to the deposit. */
export function Withdraw({ deposit, held, withdrawals, from, wasPaid, paidTo, open, allowed, second, onRegister }: Props) {
  const { say } = useNetwork();
  const state = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  // A payment to a link is shown at the link, not here.
  const ours = state.deposit === deposit.hash && !state.paying;
  const working = ours ? state.working : undefined;
  const problem = ours && !working ? state.problem : undefined;
  const offer = ours ? state.offer : undefined;
  const unsettled = state.withdrawals.filter((one) => one.deposit === deposit.hash && !one.outcome);
  const waiting = unsettled.length > 0;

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
      {problem === "unregistered" && allowed && open && (
        <div className="actions">
          <button type="button" onClick={onRegister}>
            Register this wallet
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              withdrawals.cancel();
            }}
          >
            Not now
          </button>
        </div>
      )}
      {open && !state.working && unsettled.some(({ pays }) => !pays) && (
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
          from={from}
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
            className={second ? "quiet" : undefined}
            onClick={() => {
              setAsking(true);
            }}
          >
            Withdraw privately
          </button>
        </div>
      )}
      {/* While the wallet has to be registered first, that is the only thing to do here. */}
      {allowed && open && !waiting && !offer && asking && problem !== "unregistered" && (
        <Ask
          second={second}
          held={held}
          from={from}
          wasPaid={wasPaid}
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

type AskProps = Pick<Props, "held" | "from" | "wasPaid" | "paidTo" | "second"> & {
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onAsk: (amount: bigint | "all", recipient: Hex) => void;
  onCancel: () => void;
};

function Ask({ held, from, wasPaid, paidTo, second, draft, onDraft, onAsk, onCancel }: AskProps) {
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
        else if (!wasPaid && isAddress(from) && isAddressEqual(recipient, from)) {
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
      {wasPaid ? (
        <p>
          Anyone can see the address, the amount and the time, but not that this is money you were paid. Whoever
          paid you knows how much it was, so another amount, and some time in between, make it harder for them to
          recognise.
        </p>
      ) : (
        <p>
          Anyone can see the address, the amount and the time, but not which deposit it came from. An
          amount unlike your deposit, and some time in between, make the two harder to match. So does an
          address that has never sent money to this wallet or received any from it.
        </p>
      )}
      <div className="actions">
        <button type="submit" className={second ? "quiet" : undefined}>
          See the fee
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          Not now
        </button>
      </div>
    </form>
  );
}

type ReviewProps = { offer: Offer; from: string; withdrawals: Withdrawals; onConfirm: () => void };

function Review({ offer, from, withdrawals, onConfirm }: ReviewProps) {
  const { amount: eth } = useNetwork();
  const { note, amount, recipient, maxFee, registers } = offer;
  // A payment to a link has its own review (Pay.tsx).
  if (typeof recipient !== "string") return null;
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
        {registers && (
          <div className="arrives">
            <dt>This wallet’s own address, shown beside it</dt>
            <dd>{from}</dd>
          </div>
        )}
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
      {registers ? (
        <p>
          0xbow’s relayer sends it and pays the network fee. The pool has not seen this wallet before, so the
          same transaction registers it, and <strong>anyone can see its own address beside the address you
          withdraw to</strong>. If the two must stay apart, never use this wallet’s own address in public.
          Once sent, it cannot be undone.
        </p>
      ) : (
        <p>
          0xbow’s relayer sends it and pays the network fee, so your own address never appears. Once sent,
          it cannot be undone.
        </p>
      )}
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

/** Withdrawals and payments the pool has recorded, found in its public log. */
export function WithdrawalReceipts({ path }: { path: readonly Withdrawal[] }) {
  const { network, amount: eth } = useNetwork();
  return path.map(({ change, withdrawn, pays, recipient, amount }) => {
    if (!withdrawn) return null;
    const { paid, total, block, hash } = withdrawn;
    return (
      <section key={change.commitment} className="withdrawn">
        <h4 className="approved">
          <span className="sum">{unitWhole(eth(BigInt(pays ? amount : paid ? paid.received : total)))}</span>
          {pays ? " was paid privately." : paid ? " was withdrawn privately." : " left the pool privately."}
        </h4>
        <Proof
          says={
            pays
              ? "Found on this device in the pool’s public log, read through Nym. The log does not show the amount, only a sealed record of it, which matches what this device sent."
              : "Found on this device in the pool’s public log, read through Nym."
          }
        >
          <dl className="facts">
            {pays && (
              <div>
                <dt>Paid to</dt>
                <dd>Whoever made link {linkCode({ paymentId: pays.paymentId, noteAddressHash: recipient })}</dd>
              </div>
            )}
            {paid && !pays && (
              <div>
                <dt>Sent to</dt>
                <dd>{paid.to}</dd>
              </div>
            )}
            {(pays ?? paid) && (
              <div>
                <dt>Relayer’s fee</dt>
                <dd>
                  <Fee wei={BigInt(pays ? total : (paid?.fee ?? 0))} />
                </dd>
              </div>
            )}
            <div>
              <dt>In block</dt>
              <dd>{count(BigInt(block))}</dd>
            </div>
            <div>
              <dt>Transaction</dt>
              <dd>{hash}</dd>
            </div>
          </dl>
          <p>
            Asking {network.name} about this transaction would show that it is yours; so would opening it in a
            block explorer without Nym.
          </p>
        </Proof>
      </section>
    );
  });
}
