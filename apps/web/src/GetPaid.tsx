import { useEffect, useState, useSyncExternalStore } from "react";
import type { Hex } from "viem";
import { readAmount } from "./amount";
import { CoinChoice } from "./Choice";
import { Elapsed } from "./Elapsed";
import { clock, count, dateTime } from "./format";
import { useMoney } from "./money";
import { useNetwork } from "./network";
import { unitWhole } from "./Unit";
import { settles } from "./wallet/coins";
import type { Links, LinksProblem, MadeLink, Received } from "./wallet/links";
import { NATIVE } from "./wallet/networks";
import { linkCode, linkFor, type PaymentLink } from "./wallet/paymentLink";

type Props = {
  links: Links;
  open: boolean;
  /** Sending the newest link is what to do next in this step. */
  lead: boolean;
  /** The form for a new link is open. */
  asking: boolean;
  onAsk: (asking: boolean) => void;
};

/** Makes links to be paid through, and says whether each one was paid. */
export function GetPaid({ links, open, lead, asking, onAsk: setAsking }: Props) {
  const { network, say } = useNetwork();
  const { made, received, problem } = useSyncExternalStore(links.subscribe, () => links.state);
  const { waiting } = links;
  const [latest, ...older] = [...waiting].reverse();
  const settled = made.filter((one) => !waiting.includes(one)).reverse();
  const others = older.length + settled.length;
  return (
    <div className="get-paid">
      {made.length === 0 && (
        <p>
          Make a link and send it to whoever owes you. They pay it from inside the pool, so the chain shows
          neither of you, nor the amount.
          {network.relayer.registers ? ` You need no ${network.coin} to start.` : ` To withdraw it, you need a little ${network.coin} of your own on ${network.name}.`}
        </p>
      )}
      {latest && <Slip key={latest.index} links={links} made={latest} lead={lead && !asking} />}
      {latest && <Looking links={links} open={open} latest={latest} />}
      {problem && problem !== "unreachable" && (
        <p role="alert" className="bad">
          {PROBLEMS[problem]}
        </p>
      )}
      {asking ? (
        <Ask
          onMake={(amount, tokenId) =>
            void links.make(amount, tokenId).then((link) => {
              if (link) setAsking(false);
            })
          }
          onCancel={() => {
            setAsking(false);
          }}
        />
      ) : (
        <div className="actions">
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setAsking(true);
            }}
          >
            {made.length === 0 ? "Make a payment link" : "Make another link"}
          </button>
        </div>
      )}
      {others > 0 && (
        <details className="ledger-more">
          <summary>
            {count(others)} other {others === 1 ? "link" : "links"}
          </summary>
          {older.map((one) => (
            <Slip key={one.index} links={links} made={one} lead={false} />
          ))}
          {settled.length > 0 && (
            <ul className="links">
              {settled.map((one) => (
                <Settled key={one.index} made={one} notes={received.filter(({ index }) => index === one.index).map(({ note }) => note)} />
              ))}
            </ul>
          )}
        </details>
      )}
      {latest && <p>{say("Anyone who has the link can see whether it was paid, but not by whom or how much. Send it only to the person who should pay you.")}</p>}
    </div>
  );
}

/** What became of a link that is no longer waiting. Whoever paid it chose the coin and the amount, so both are compared. */
function Settled({ made, notes }: { made: MadeLink; notes: readonly Received["note"][] }) {
  const { coin, worth, amount, held } = useMoney();
  const { tokenId = NATIVE } = made;
  const wanted = BigInt(made.amount);
  const got = new Map<Hex, bigint>();
  for (const note of notes) got.set(note.tokenId, (got.get(note.tokenId) ?? 0n) + BigInt(note.value));
  const units = got.get(tokenId) ?? 0n;
  const asked = coin(tokenId);
  const inFull = got.size === 1 && asked && settles(asked, worth(units, tokenId) ?? 0n, wanted);
  return (
    <li>
      {amount(wanted, tokenId)}
      {got.size === 0 ? ", not paid before it expired" : inFull ? ", paid" : `, but ${[...got].map(([id, paid]) => held(paid, id)).join(" and ")} was paid`}
    </li>
  );
}

const PROBLEMS: Record<Exclude<LinksProblem, "unreachable">, string> = {
  unsaved: "This browser would not save your links, and Cutout does not show one it could lose. Free some storage and try again.",
  "too-many": "You made 64 links today, which is the most for one day. Use one that is not paid yet, or make a new one tomorrow.",
};

/** What is known about whether the newest link was paid. Never calls an unfinished look an answer. */
function Looking({ links, open, latest }: { links: Links; open: boolean; latest: MadeLink }) {
  const { network, say } = useNetwork();
  const { working, problem, checkedAt, behind } = useSyncExternalStore(links.subscribe, () => links.state);
  if (working?.step === "all") {
    return (
      <div role="status" className="progress">
        <h4>Reading the pool’s whole record…</h4>
        {working.parts && working.parts.of > 1 && (
          <p>
            Part {count(Math.min(working.parts.done + 1, working.parts.of))} of {count(working.parts.of)}
          </p>
        )}
        <p>
          Keep this page open. It can take a few minutes on a slow line. <Elapsed since={working.startedAt} />
        </p>
      </div>
    );
  }
  if (!open) return <p>Open the tunnel to see whether it was paid.</p>;
  if (problem === "unreachable") {
    return <p>{say("The last look did not finish: {chain} or 0xbow did not answer through the tunnel. Cutout tries again every half minute.")}</p>;
  }
  if (behind) {
    return (
      <>
        <p>
          {say("A link of yours is older than the part of {chain}’s record that Cutout reads at a glance. To look further back, it downloads the pool’s whole record: {history} of history and {notes} of notes.")}
        </p>
        <div className="actions">
          <button type="button" className="quiet" disabled={working !== undefined} onClick={() => void links.check(true)}>
            Look further back
          </button>
        </div>
      </>
    );
  }
  if (checkedAt === undefined || checkedAt < latest.createdAt) return <p>Looking for a payment on {network.name}…</p>;
  return (
    <p>
      Not paid yet. Cutout looks every half minute while this page is open. Last looked at {clock(checkedAt)}.
    </p>
  );
}

/** One link, on the same slip the payer will see. */
function Slip({ links, made, lead }: { links: Links; made: MadeLink; lead: boolean }) {
  const { amount: written } = useMoney();
  const [link, setLink] = useState<PaymentLink>();
  const [copied, setCopied] = useState<"yes" | "no">();
  const { index, amount, tokenId = NATIVE, expiresAt } = made;
  useEffect(() => {
    let left = false;
    void links.linkOf(index).then((one) => {
      if (!left) setLink(one);
    });
    return () => {
      left = true;
    };
  }, [links, index]);
  const url = link && linkFor(link, location.origin);
  return (
    <section className="slip" aria-label="Payment link">
      <div>
        <h4>
          You asked for <span className="sum">{unitWhole(written(BigInt(amount), tokenId))}</span>
        </h4>
        <p className="slip-code">
          Link <span className="code">{link ? linkCode(link) : "…"}</span>, good until {dateTime(expiresAt * 1000)}
        </p>
      </div>
      {url && (
        <>
          <label>
            Your payment link
            <input
              type="text"
              readOnly
              value={url}
              onFocus={(event) => {
                event.target.select();
              }}
            />
          </label>
          <div className="actions">
            <button
              type="button"
              className={lead ? undefined : "quiet"}
              onClick={() => {
                navigator.clipboard.writeText(url).then(
                  () => {
                    setCopied("yes");
                  },
                  () => {
                    setCopied("no");
                  },
                );
              }}
            >
              {copied === "yes" ? "Copied" : "Copy the link"}
            </button>
          </div>
          {copied === "no" && <p role="alert">This browser blocked copying. Select the link instead.</p>}
        </>
      )}
    </section>
  );
}

function Ask({ onMake, onCancel }: { onMake: (amount: bigint, tokenId: Hex) => void; onCancel: () => void }) {
  const { network } = useNetwork();
  // What people owe each other is mostly counted in dollars.
  const [coin, setCoin] = useState(() => network.coins.find(({ vault }) => vault) ?? network.coins[0]);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  return (
    <form
      aria-label="Make a payment link"
      onSubmit={(event) => {
        event.preventDefault();
        const amount = readAmount(text);
        if (!amount) {
          setProblem(`Enter an amount like ${coin.firstAmount}.`);
          return;
        }
        setProblem(undefined);
        onMake(amount, coin.tokenId);
      }}
    >
      <CoinChoice chosen={coin} onChoose={setCoin} />
      <label>
        Amount to ask for, in {coin.name}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={coin.firstAmount}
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
      <p>All of it arrives. When you withdraw it later, the relayer’s fee comes out of it.</p>
      <div className="actions">
        <button type="submit">Make the link</button>
        <button type="button" className="quiet" onClick={onCancel}>
          Not now
        </button>
      </div>
    </form>
  );
}
