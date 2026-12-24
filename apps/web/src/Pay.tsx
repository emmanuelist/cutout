import { useEffect, useState, useSyncExternalStore } from "react";
import type { Hex } from "viem";
import { AskedToPay } from "./AskedToPay";
import { Elapsed } from "./Elapsed";
import { Fee } from "./Fee";
import { useMoney } from "./money";
import { useNetwork } from "./network";
import { openedLink, useOpenedLink } from "./openedLink";
import { covers, type Holding } from "./paying";
import { unitWhole } from "./Unit";
import { NETWORKS, type Network } from "./wallet/networks";
import { linkCode, type PaymentLink } from "./wallet/paymentLink";
import type { Offer, Withdrawals } from "./wallet/withdrawals";
import { Registration } from "./Withdraw";
import { HELP, LINK_PROBLEMS, PAY_PROBLEMS, PROBLEMS, STEPS } from "./withdrawWords";

type Props = {
  withdrawals: Withdrawals;
  /** This wallet made the opened link itself. */
  own: boolean;
  holdings: readonly Holding[];
  open: boolean;
  /** Nothing else is being sent. */
  free: boolean;
  onNetwork: (key: Network["key"]) => void;
  onRegister: () => void;
  onRegistered: () => void;
};

/** Pays the link this page was opened with, from inside the pool, and says what is missing until it can. */
export function Pay({ withdrawals, own, holdings, open, free, onNetwork, onRegister, onRegistered }: Props) {
  const { network, say } = useNetwork();
  const money = useMoney();
  const read = useOpenedLink();
  const state = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const link = read && "ok" in read ? read.ok : undefined;
  const working = state.paying ? state.working : undefined;
  const problem = state.paying && !state.working ? state.problem : undefined;
  const offered = state.paying && !state.working ? state.offer : undefined;
  // Another link may have been opened since the offer was made. Registering comes first for any of them.
  const same = link && offered && (offered.registers || (typeof offered.recipient !== "string" && offered.recipient.paymentId === link.paymentId));
  const offer = same ? offered : undefined;
  useEffect(() => {
    if (offered && !offer) withdrawals.cancel();
  }, [offered, offer, withdrawals]);

  const unsettled = state.withdrawals.filter(({ outcome }) => !outcome);
  const waiting = unsettled.some(({ pays }) => pays);
  const paid = link !== undefined && state.withdrawals.some((one) => one.pays?.paymentId === link.paymentId && one.outcome === "succeeded");
  if (!read && !working && !problem && !waiting) return null;

  const here = link?.network === network.key ? link : undefined;
  // Only money in the coin it asks for can pay it, whatever else there is.
  const purse = here ? holdings.filter(({ deposit }) => BigInt(deposit.note.tokenId) === BigInt(here.tokenId)).sort((a, b) => (a.held < b.held ? 1 : -1)) : [];
  const enough = (one: Holding) => here !== undefined && covers(here, one, money.worth);
  const from = purse.find((one) => one.approved && enough(one));
  const words = problem && { ...PROBLEMS[problem], ...PAY_PROBLEMS[problem] };
  return (
    <AskedToPay
      read={read}
      leave={working || offer || !(read || problem) ? undefined : paid ? "Done" : "Not now"}
      onLeave={() => {
        if (problem) withdrawals.cancel();
        openedLink.clear();
      }}
    >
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
        {own && !working && !problem && (
          <>
            <h4>{PROBLEMS["own-link"].title}</h4>
            <p>Give it to the person who should pay you.</p>
          </>
        )}
        {words && (
          <>
            <h4 className="bad">{say(words.title)}</h4>
            <p>{say(words.help)}</p>
          </>
        )}
        {paid && !working && !problem && (
          <>
            <h4 className="approved">You paid this link.</h4>
            <p>Whoever made it finds the money on their own device. The chain shows neither of you, nor the amount.</p>
          </>
        )}
      </div>
      {problem === "unregistered" && open && free && (
        <div className="actions">
          <button type="button" onClick={onRegister}>
            Register this wallet
          </button>
        </div>
      )}
      {open && !state.working && waiting && (
        <div className="actions">
          {!problem && <p>A payment was sent, but the pool has not recorded it yet.</p>}
          <button type="button" className="quiet" onClick={() => void withdrawals.settle()}>
            Look again
          </button>
        </div>
      )}
      {offer?.registers && open && free && <Registration offer={offer} withdrawals={withdrawals} next="pay" onRegistered={onRegistered} />}
      {offer && !offer.registers && open && free && <Review offer={offer} link={link} withdrawals={withdrawals} />}
      {link && !here && (
        <>
          <p>
            The link is for {NETWORKS[link.network].name}, and your wallet is on {network.name} now.
          </p>
          <div className="actions">
            <button
              type="button"
              disabled={!free}
              onClick={() => {
                onNetwork(link.network);
              }}
            >
              Switch to {NETWORKS[link.network].name}
            </button>
          </div>
        </>
      )}
      {here && !own && !paid && !working && !offer && unsettled.length === 0 && problem !== "unregistered" && (
        from ? (
          open && free ? (
            <div className="actions">
              <button type="button" onClick={() => void withdrawals.begin(from.deposit, here.amount, here)}>
                Pay {money.amount(here.amount, here.tokenId)}
              </button>
            </div>
          ) : (
            !open && <p>Open the tunnel to pay it.</p>
          )
        ) : (
          problem !== "replaced" && <p>{missing(money.amount(here.amount, here.tokenId), purse, enough, money.held)}</p>
        )
      )}
    </AskedToPay>
  );
}

/** What has to happen before the link can be paid. `purse` is the money in the coin it asks for, the most first. */
function missing(asked: string, purse: readonly Holding[], enough: (one: Holding) => boolean, written: (units: bigint, tokenId: Hex) => string): string {
  const [most] = purse;
  if (!most) {
    return `You pay it from inside the pool, so first deposit more than ${asked}: the relayer’s fee comes out of it too. 0xbow then reviews the deposit, which can take an hour or more.`;
  }
  if (enough(most)) return "You can pay it here once your deposit is approved.";
  return `A payment comes out of one deposit, and the most you have in one is ${written(most.held, most.deposit.note.tokenId)}. To pay this, make a deposit of more than ${asked}, under “More with this wallet”: the relayer’s fee comes out of it too.`;
}

function Review({ offer, link, withdrawals }: { offer: Offer; link: PaymentLink | undefined; withdrawals: Withdrawals }) {
  const { amount: exact, held } = useMoney();
  const { note, amount, units, maxFee } = offer;
  const { tokenId } = note;
  return (
    <div className="take-back review" role="group" aria-label="Check the payment">
      <h4>Check it before it is sent.</h4>
      <dl className="facts">
        <div>
          <dt>They receive</dt>
          <dd>{unitWhole(exact(amount, tokenId))}</dd>
        </div>
        <div>
          <dt>Paid to</dt>
          <dd>Whoever made link {link && <span className="code">{linkCode(link)}</span>}</dd>
        </div>
        <div>
          <dt>Relayer’s fee, at most</dt>
          <dd>
            <Fee wei={maxFee} of={tokenId} />
          </dd>
        </div>
        <div>
          <dt>Stays in the pool for you, at least</dt>
          <dd>{unitWhole(held(BigInt(note.value) - units - maxFee, tokenId))}</dd>
        </div>
      </dl>
      <p>
        The money stays inside the pool. Anyone can see that a payment was made and what the relayer took, but not
        the amount, who paid or who was paid. The person you pay may be able to tell which deposit it came from. Once
        sent, it cannot be undone.
      </p>
      <div className="actions">
        <button type="button" onClick={() => void withdrawals.confirm()}>
          Pay {exact(amount, tokenId)}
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
    </div>
  );
}

type PasteLinkProps = { asking: boolean; onAsk: (asking: boolean) => void };

/** Takes a payment link from whatever message it came in. Opening it is the same as following it. */
export function PasteLink({ asking, onAsk: setAsking }: PasteLinkProps) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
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
          Pay someone privately
        </button>
      </div>
    );
  }
  return (
    <form
      aria-label="Pay someone privately"
      onSubmit={(event) => {
        event.preventDefault();
        const read = openedLink.open(text);
        if (!read) setProblem("That is not a Cutout payment link. One has #pay= in it.");
        else if ("problem" in read) {
          const { title, help } = LINK_PROBLEMS[read.problem];
          setProblem(`${title} ${help}`);
        } else {
          setAsking(false);
          setText("");
          setProblem(undefined);
        }
      }}
    >
      <label>
        The payment link they sent you
        <input
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={`${location.host}/#pay=…`}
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
        They make it in their own Cutout wallet, under “Get paid privately”. The money moves inside the pool, so
        the chain shows neither of you, nor the amount.
      </p>
      <div className="actions">
        <button type="submit">Open the link</button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAsking(false);
            setProblem(undefined);
          }}
        >
          Not now
        </button>
      </div>
    </form>
  );
}
