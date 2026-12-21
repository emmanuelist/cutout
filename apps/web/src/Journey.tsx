import type { ReactNode } from "react";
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

type Mark = "done" | "now" | "next" | "down" | "skipped";

const SAID: Record<Mark, string> = { done: "done", now: "you are here", next: "not yet", down: "down", skipped: "skipped, the deposit was taken back" };

type Props = {
  now: Stop;
  tunnel: TunnelState["phase"];
  title: string;
  /** The one step being taken. */
  step: ReactNode;
  /** What is already done, and the wallet's other tools. */
  ledger?: ReactNode;
  /** The money came out by taking it back, so approval and the private withdrawal never happened. */
  tookBack?: boolean;
};

/**
 * The wallet as one route: a line of stops, the current step raised on its own, and everything
 * finished folded into a ledger beside or below it. The tunnel stop is its real state, not its order.
 */
export function Journey({ now, tunnel, title, step, ledger, tookBack = false }: Props) {
  const here = STOPS.findIndex(([key]) => key === now);
  const mark = (key: (typeof STOPS)[number][0], index: number): Mark => {
    if (key === "tunnel") return tunnel === "open" ? "done" : tunnel === "down" ? "down" : "next";
    if (tookBack && (key === "approval" || key === "withdraw")) return "skipped";
    return index < here ? "done" : index === here ? "now" : "next";
  };
  return (
    <section className="panel wallet journey" aria-labelledby="wallet-title">
      <div className="route">
        <ol aria-label="Your route">
          {STOPS.map(([key, name], index) => {
            const state = mark(key, index);
            return (
              <li key={key} data-mark={state} data-side={index >= 5 ? "private" : "public"} aria-current={state === "now" ? "step" : undefined}>
                <span className="stop-name">{name}</span>
                <span className="hidden">, {SAID[state]}</span>
              </li>
            );
          })}
        </ol>
        <p className="route-where" aria-hidden="true">
          Step {here + 1} of {STOPS.length}
          {here + 1 < STOPS.length && <>, then {STOPS[here + 1]?.[1].toLowerCase()}</>}
        </p>
      </div>
      <div className="step" data-stop={now}>
        <h2 id="wallet-title">{title}</h2>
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
