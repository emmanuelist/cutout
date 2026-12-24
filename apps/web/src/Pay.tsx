import { useEffect, useState, useSyncExternalStore } from "react";
import { AskedToPay } from "./AskedToPay";
import { Elapsed } from "./Elapsed";
import { Fee } from "./Fee";
import { useNetwork } from "./network";
import { openedLink, useOpenedLink } from "./openedLink";
import { unitWhole } from "./Unit";
import type { Deposited } from "./wallet/approvals";
import type { Links } from "./wallet/links";
import { NETWORKS, type Network } from "./wallet/networks";
import { linkCode, type PaymentLink } from "./wallet/paymentLink";
import type { Offer, Withdrawals } from "./wallet/withdrawals";
import { HELP, LINK_PROBLEMS, PAY_PROBLEMS, PROBLEMS, STEPS } from "./withdrawWords";

/** Money this wallet has in the pool, from one deposit or one payment. */
export type Holding = { deposit: Deposited; held: bigint; approved: boolean };

type Props = {
  withdrawals: Withdrawals;
  links: Links;
  holdings: readonly Holding[];
  open: boolean;
  /** Nothing else is being sent. */
  free: boolean;
  onNetwork: (key: Network["key"]) => void;
  onRegister: () => void;
};

/** Pays the link this page was opened with, from inside the pool, and says what is missing until it can. */
export function Pay({ withdrawals, links, holdings, open, free, onNetwork, onRegister }: Props) {
  const { network, amount: eth, say } = useNetwork();
  const read = useOpenedLink();
  const state = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const link = read && "ok" in read ? read.ok : undefined;
  const working = state.paying ? state.working : undefined;
  const problem = state.paying && !state.working ? state.problem : undefined;
  const offered = state.paying && !state.working ? state.offer : undefined;
  // Another link may have been opened since the offer was made.
  const offer = link && offered && typeof offered.recipient !== "string" && offered.recipient.paymentId === link.paymentId ? offered : undefined;
  useEffect(() => {
    if (offered && !offer) withdrawals.cancel();
  }, [offered, offer, withdrawals]);
  const own = useOwnLink(links, link);

  const unsettled = state.withdrawals.filter(({ outcome }) => !outcome);
  const waiting = unsettled.some(({ pays }) => pays);
  const paid = link !== undefined && state.withdrawals.some((one) => one.pays?.paymentId === link.paymentId && one.outcome === "succeeded");
  if (!read && !working && !problem && !waiting) return null;

  const here = link?.network === network.key ? link : undefined;
  const from = here && holdings.filter(({ held, approved }) => approved && held > here.amount).sort((a, b) => (a.held < b.held ? 1 : -1))[0];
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
            <p>
              {say(words.help)}
              {problem === "unregistered" &&
                network.relayer.registers &&
                " Or withdraw some of it first: the relayer then registers this wallet on the way, and it needs no coins."}
            </p>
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
      {offer && open && free && <Review offer={offer} link={link} withdrawals={withdrawals} />}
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
                Pay {eth(here.amount)}
              </button>
            </div>
          ) : (
            !open && <p>Open the tunnel to pay it.</p>
          )
        ) : (
          <p>{missing(here, holdings, eth)}</p>
        )
      )}
    </AskedToPay>
  );
}

/** Whether this wallet made the link itself. Worked out on this device, before anything is asked of anybody. */
function useOwnLink(links: Links, link: PaymentLink | undefined): boolean {
  const [ours, setOurs] = useState<PaymentLink>();
  useEffect(() => {
    if (!link) return;
    let left = false;
    links.isOurs(link).then(
      (yes) => {
        if (yes && !left) setOurs(link);
      },
      // Then the same check stops the payment before anything is sent.
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [links, link]);
  return link !== undefined && ours === link;
}

/** What has to happen before the link can be paid. */
function missing({ amount }: PaymentLink, holdings: readonly Holding[], eth: (wei: bigint) => string): string {
  const most = holdings.reduce((a, { held }) => (held > a ? held : a), 0n);
  if (most > amount) return "You can pay it here once your deposit is approved.";
  if (most > 0n) {
    return `A payment comes out of one deposit, and the most you have in one is ${eth(most)}. To pay this, make a deposit of more than ${eth(amount)}: the relayer’s fee comes out of it too.`;
  }
  return `You pay it from inside the pool, so first deposit more than ${eth(amount)}: the relayer’s fee comes out of it too. 0xbow then reviews the deposit, which can take an hour or more.`;
}

function Review({ offer, link, withdrawals }: { offer: Offer; link: PaymentLink | undefined; withdrawals: Withdrawals }) {
  const { amount: eth } = useNetwork();
  const { note, amount, maxFee } = offer;
  return (
    <div className="take-back review" role="group" aria-label="Check the payment">
      <h4>Check it before it is sent.</h4>
      <dl className="facts">
        <div>
          <dt>They receive</dt>
          <dd>{unitWhole(eth(amount))}</dd>
        </div>
        <div>
          <dt>Paid to</dt>
          <dd>Whoever made link {link && <span className="code">{linkCode(link)}</span>}</dd>
        </div>
        <div>
          <dt>Relayer’s fee, at most</dt>
          <dd>
            <Fee wei={maxFee} />
          </dd>
        </div>
        <div>
          <dt>Stays in the pool for you, at least</dt>
          <dd>{eth(BigInt(note.value) - amount - maxFee)}</dd>
        </div>
      </dl>
      <p>
        The money stays inside the pool. Anyone can see that a payment was made and what the relayer took, but not
        the amount, who paid or who was paid. The person you pay may be able to tell which deposit it came from. Once
        sent, it cannot be undone.
      </p>
      <div className="actions">
        <button type="button" onClick={() => void withdrawals.confirm()}>
          Pay {eth(amount)}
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
