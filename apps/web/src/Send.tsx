import { useState, useSyncExternalStore } from "react";
import { isAddress, isAddressEqual, type Hex } from "viem";
import { readAmount } from "./amount";
import { CoinChoice } from "./Choice";
import { count } from "./format";
import { Fee } from "./Fee";
import { useMoney } from "./money";
import { useNetwork } from "./network";
import { unitWhole } from "./Unit";
import { NoReceipt, ReceiptSource, type ReceiptRead } from "./NoReceipt";
import type { Deposits, Receipt, SendOffer, SentTransaction } from "./wallet/deposits";
import { isPoolAddress, NATIVE } from "./wallet/networks";

type Props = {
  deposits: Deposits;
  /** The wallet's own address. */
  from: string;
  /** Addresses that private withdrawals were paid to. */
  withdrewTo: readonly string[];
  /** This wallet still has money in the pool. */
  inPool: boolean;
  busy: boolean;
};

/** Sends money from the wallet's own address, in public, to any other address. */
export function Send({ deposits, from, withdrewTo, inPool, busy }: Props) {
  const { network } = useNetwork();
  const { offer } = useSyncExternalStore(deposits.subscribe, () => deposits.state);
  const [asking, setAsking] = useState(false);
  const [coin, setCoin] = useState(network.coins[0]);
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const [problem, setProblem] = useState<string>();

  // What was typed is kept while the fee is worked out.
  if (busy) return null;
  if (offer) {
    return (
      <Review
        offer={offer}
        exposes={withdrewTo.some((one) => one.toLowerCase() === offer.to.toLowerCase())}
        inPool={inPool}
        onConfirm={() => {
          void deposits.send().then(() => {
            if (deposits.state.problem) return;
            setAsking(false);
            setTo("");
            setText("");
            setAll(false);
          });
        }}
        onChange={() => {
          deposits.dismiss();
        }}
      />
    );
  }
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
          Send to another address
        </button>
      </div>
    );
  }
  return (
    <form
      aria-label="Send to another address"
      onSubmit={(event) => {
        event.preventDefault();
        const recipient = to.trim();
        const amount = all ? "all" : readAmount(text);
        if (!isAddress(recipient)) setProblem("That is not a valid address. Copy it again: it starts with 0x and has 42 characters.");
        else if (isPoolAddress(network, recipient)) setProblem("That address belongs to the pool or to nobody, so the money would be lost.");
        else if (isAddress(from) && isAddressEqual(recipient, from)) setProblem("That is this wallet’s own address.");
        else if (!amount) setProblem(`Enter an amount like ${coin.example}.`);
        else {
          setProblem(undefined);
          void deposits.priceSend(recipient, amount, coin.tokenId);
        }
      }}
    >
      <CoinChoice chosen={coin} onChoose={setCoin} />
      <label>
        Send from your deposit address to, on {network.name}
        <input
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="0x…"
          value={to}
          onChange={(event) => {
            setTo(event.target.value);
          }}
        />
      </label>
      <label>
        Amount to send, in {coin.name}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={all}
          value={all ? "" : text}
          placeholder={!all ? coin.example : coin.vault ? "Everything" : "Everything, less the network fee"}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </label>
      <label className="lighter">
        <input
          type="checkbox"
          checked={all}
          onChange={(event) => {
            setAll(event.target.checked);
          }}
        />
        Send everything
        <small>Only what is at this address, not what is in the pool.</small>
      </label>
      {problem && (
        <p role="alert" className="bad">
          {problem}
        </p>
      )}
      <p>
        This is an ordinary payment, not a private one: anyone can see both addresses and the amount.
        {coin.vault && ` Its network fee is paid in ${network.coin}.`}
      </p>
      <div className="actions">
        <button type="submit">See the network fee</button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            deposits.dismiss();
            setProblem(undefined);
            setAsking(false);
          }}
        >
          Not now
        </button>
      </div>
    </form>
  );
}

type ReviewProps = { offer: SendOffer; exposes: boolean; inPool: boolean; onConfirm: () => void; onChange: () => void };

function Review({ offer, exposes, inPool, onConfirm, onChange }: ReviewProps) {
  const { amount: written, coin } = useMoney();
  const { to, amount, tokenId, maxFee, leaves, runsCode } = offer;
  return (
    <div className="take-back review" role="group" aria-label="Check the payment">
      <h4>Check it before it is sent.</h4>
      <dl className="facts">
        <div>
          <dt>Arrives</dt>
          <dd>{unitWhole(written(amount, tokenId))}</dd>
        </div>
        <div>
          <dt>At</dt>
          <dd>{to}</dd>
        </div>
        <div>
          <dt>Network fee, at most</dt>
          <dd>
            <Fee wei={maxFee} />
          </dd>
        </div>
        <div>
          <dt>Stays at your address, at least</dt>
          <dd>{unitWhole(written(leaves, tokenId))}</dd>
        </div>
      </dl>
      {exposes && (
        <p>
          <strong className="bad">This would undo your private withdrawal.</strong> You withdrew to this
          address. Paying it from your deposit address shows everyone that both are yours. Send to a
          different address instead.
        </p>
      )}
      {runsCode && (
        <p>
          <strong>This address runs code.</strong> It is a contract or a smart account. Continue only if
          you know it accepts {coin(tokenId)?.name} sent this way.
        </p>
      )}
      {inPool && (
        <p>
          You still have money in the pool. Withdrawing it privately needs nothing at this address, but
          taking a deposit back does, for the network fee.
        </p>
      )}
      <p>Once sent, it cannot be undone.</p>
      <div className="actions">
        <button type="button" onClick={onConfirm}>
          {exposes ? "Send anyway" : `Send ${written(amount, tokenId)}`}
        </button>
        <button type="button" className="quiet" onClick={onChange}>
          Change it
        </button>
      </div>
    </div>
  );
}

type SentProps = { transactions: readonly SentTransaction[]; receipts: ReadonlyMap<Hex, Receipt>; open: boolean; read: ReceiptRead };

/** Payments the chain has settled. The amount and the address are the chain's, not what we asked for. */
export function SentReceipts({ transactions, receipts, open, read }: SentProps) {
  const { amount: written } = useMoney();
  const sent = transactions.filter(({ sends, outcome }) => sends && outcome === "succeeded");
  return [...sent].reverse().map(({ hash }) => {
    const receipt = receipts.get(hash);
    const paid = receipt?.paid;
    return (
      <article key={hash} className="receipt">
        <h3>{paid ? `${written(paid.value, paid.tokenId ?? NATIVE)} was sent.` : "A payment from this wallet"}</h3>
        {receipt && paid ? (
          <>
            <dl className="facts">
              <div>
                <dt>Sent to</dt>
                <dd>{paid.to}</dd>
              </div>
              <div>
                <dt>In block</dt>
                <dd>{count(receipt.block)}</dd>
              </div>
              {receipt.fee !== undefined && (
                <div>
                  <dt>Network fee</dt>
                  <dd>
                    <Fee wei={receipt.fee} />
                  </dd>
                </div>
              )}
              <div>
                <dt>Transaction</dt>
                <dd>{hash}</dd>
              </div>
            </dl>
            <p>
              <ReceiptSource receipt={receipt} />
            </p>
          </>
        ) : (
          <NoReceipt open={open} read={read} />
        )}
      </article>
    );
  });
}
