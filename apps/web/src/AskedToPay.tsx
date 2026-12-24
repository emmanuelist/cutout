import { useEffect, type ReactNode } from "react";
import { dateTime } from "./format";
import { inCoins } from "./network";
import { openedLink } from "./openedLink";
import { unitWhole } from "./Unit";
import { coinOf } from "./wallet/coins";
import { NETWORKS } from "./wallet/networks";
import { linkCode, type LinkRead } from "./wallet/paymentLink";
import { LINK_PROBLEMS } from "./withdrawWords";

type Props = {
  read: LinkRead | undefined;
  /** What comes next, or how the payment is going. */
  children?: ReactNode;
  /** The button that puts the request away. None while something is being sent or checked. */
  leave?: string | undefined;
  onLeave: () => void;
};

/** What the opened payment link asks for, on the same slip its maker sees. Above whatever step comes next. */
export function AskedToPay({ read, children, leave, onLeave }: Props) {
  const link = read && "ok" in read ? read.ok : undefined;
  const trouble = read && "problem" in read ? LINK_PROBLEMS[read.problem] : undefined;
  useEffect(() => {
    // Like any link into a page, it takes the reader to what it is about. Once, so later steps stay put.
    if (read && openedLink.takeFresh()) document.getElementById("asked-title")?.focus();
  }, [read]);
  return (
    <section className="slip" data-piece="" aria-label="Payment request">
      {trouble && (
        <>
          <h3 id="asked-title" tabIndex={-1} className="bad">
            {trouble.title}
          </h3>
          <p>{trouble.help}</p>
        </>
      )}
      {link && (
        <div>
          <h3 id="asked-title" tabIndex={-1}>
            {/* The link names its own network and coin, whatever this wallet is set to. */}
            You were asked for <span className="sum">{unitWhole(inCoins(link.amount, coinOf(NETWORKS[link.network], link.tokenId)?.name ?? link.tokenId))}</span>
          </h3>
          <p className="slip-code">
            Link <span className="code">{linkCode(link)}</span>, good until {dateTime(link.expiresAt * 1000)}
          </p>
        </div>
      )}
      {children}
      {leave && (
        <div className="actions">
          <button type="button" className="quiet" onClick={onLeave}>
            {trouble ? "Close" : leave}
          </button>
        </div>
      )}
    </section>
  );
}
