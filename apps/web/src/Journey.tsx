import { useEffect, useRef, type ReactNode } from "react";
import type { TunnelState } from "./net/tunnel";

/** The stops from a public deposit to a private withdrawal, in the order a first-timer walks them. */
export type Stop = "wallet" | "fund" | "deposit" | "approval" | "withdraw" | "received";

const STOPS = [
  ["tunnel", "Tunnel"],
  ["wallet", "Wallet"],
  ["fund", "Fund"],
  ["deposit", "Deposit"],
  ["approval", "Approval"],
  ["withdraw", "Withdraw"],
  ["received", "Received"],
] as const;

const WHERE_NEXT: Record<Stop, string> = {
  wallet: "Then fund it, deposit, and withdraw privately.",
  fund: "Then deposit, wait for approval, and withdraw privately.",
  deposit: "Then approval, then the private withdrawal.",
  approval: "Then the private withdrawal.",
  withdraw: "Then it arrives at the new address.",
  received: "The money is out of the pool.",
};

type Mark = "done" | "now" | "next" | "down" | "skipped";

const SAID: Record<Exclude<Mark, "skipped">, string> = { done: "done", now: "you are here", next: "not yet", down: "down" };

type Props = {
  now: Stop;
  tunnel: TunnelState["phase"];
  title: string;
  /** The one step being taken. */
  step: ReactNode;
  /** What is already done, and the wallet's other tools. */
  ledger?: ReactNode;
  /** The money came out in public, so approval and the private withdrawal never happened. */
  tookBack?: boolean;
  /** The money came through a payment link, so nothing was funded or deposited here. */
  paidIn?: boolean;
};

/**
 * The wallet as one route: a line of stops, the current step raised on its own, and everything
 * finished folded into a ledger beside or below it. The tunnel stop is its real state, not its order.
 */
export function Journey({ now, tunnel, title, step, ledger, tookBack = false, paidIn = false }: Props) {
  const here = STOPS.findIndex(([key]) => key === now);
  // A new step settles into place, so the change of step is seen; the first one is simply there.
  const stepBox = useRef<HTMLDivElement>(null);
  const shown = useRef(now);
  useEffect(() => {
    if (shown.current === now) return;
    shown.current = now;
    const box = stepBox.current;
    // Without the Web Animations API the step is simply there.
    if (typeof box?.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    box.animate(
      [
        { opacity: 0, translate: "0 0.75rem" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [now]);
  const mark = (key: (typeof STOPS)[number][0], index: number): Mark => {
    if (key === "tunnel") return tunnel === "open" ? "done" : tunnel === "down" ? "down" : "next";
    if (tookBack && (key === "approval" || key === "withdraw")) return "skipped";
    if (paidIn && (key === "fund" || key === "deposit")) return "skipped";
    return index < here ? "done" : index === here ? "now" : "next";
  };
  return (
    <section className="panel wallet journey" aria-labelledby="wallet-title">
      <div className="route">
        <ol aria-label="Your route">
          {STOPS.map(([key, name], index) => {
            const state = mark(key, index);
            return (
              <li key={key} data-mark={state} data-side={index >= 5 && !tookBack ? "private" : "public"} aria-current={state === "now" ? "step" : undefined}>
                {/* The tunnel is a state, not a step to finish first: a wallet is made without it. */}
                <span className="stop-name">{key === "tunnel" && state !== "done" ? (state === "down" ? "Tunnel down" : "Tunnel closed") : name}</span>
                <span className="hidden">
                  ,{" "}
                  {key === "tunnel" && state === "next"
                    ? "nothing of yours is sent until it is open"
                    : state !== "skipped"
                      ? SAID[state]
                      : key === "fund" || key === "deposit"
                        ? "skipped, you were paid inside the pool"
                        : paidIn
                          ? "skipped, the money was taken out in public"
                          : "skipped, the deposit was taken back"}
                </span>
              </li>
            );
          })}
        </ol>
        {!tookBack && <p className="route-key">Teal: the private part, paid from the pool to a new address.</p>}
        <p className="route-where" aria-hidden="true">
          Step {here + 1} of {STOPS.length}: {STOPS[here]?.[1]}.{" "}
          {WHERE_NEXT[now]}
          {tunnel === "down" ? " The tunnel is down, so nothing is sent." : tunnel !== "open" && now !== "wallet" ? " The tunnel is closed, so nothing is sent." : ""}
        </p>
      </div>
      <div ref={stepBox} className="step" data-stop={now} data-took-back={tookBack || undefined}>
        <h2 id="wallet-title" tabIndex={-1}>{title}</h2>
        {step}
      </div>
      {ledger && <div className="ledger">{ledger}</div>}
    </section>
  );
}

/** A titled group in the ledger, shown only when it has something in it. */
export function LedgerGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="ledger-group">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
