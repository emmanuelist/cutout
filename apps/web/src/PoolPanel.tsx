import { useEffect, useSyncExternalStore } from "react";
import { Elapsed } from "./Elapsed";
import { count } from "./format";
import { tunnel as appTunnel, type Tunnel } from "./net/tunnel";
import { pool as appPool, type Pool, type PoolFailure, type PoolState, type VerifiedPool } from "./pool/poolState";

type Props = { pool?: Pool; via?: Pick<Tunnel, "state" | "subscribe"> };

/** Reads the pool each time the tunnel opens, and shows it only once the chain has confirmed it. */
export function PoolPanel({ pool = appPool, via = appTunnel }: Props) {
  const state = useSyncExternalStore(pool.subscribe, () => pool.state);
  const open = useSyncExternalStore(via.subscribe, () => via.state.phase === "open");

  useEffect(() => {
    if (open) void pool.load();
  }, [open, pool]);

  if (state.phase === "idle") return null;
  return (
    <section className="panel" data-phase={state.phase} aria-labelledby="pool-state">
      <div role="status">
        <h2 id="pool-state">{heading(state)}</h2>
        <Explanation state={state} />
      </div>
      {state.phase === "ready" && <PoolFacts pool={state.pool} />}
      {state.phase === "failed" && open && (
        <button type="button" onClick={() => void pool.load()}>
          Read it again
        </button>
      )}
      {state.phase === "failed" && !open && <p>Open the tunnel to read it again.</p>}
    </section>
  );
}

function heading(state: PoolState): string {
  switch (state.phase) {
    case "ready":
      return "Pool checked.";
    case "failed":
      return state.reason === "refused" ? "Pool data refused." : "Pool not read.";
    default:
      return "Reading the pool…";
  }
}

const STEPS = {
  starting: "Getting the code that checks the pool, about 1 MB the first time.",
  downloading:
    "Downloading the pool’s public history through Nym, about 1 MB. This can take a few minutes.",
  checking: "Checking the pool’s history against BNB Chain.",
};

const FAILURES: Record<PoolFailure, string> = {
  unreachable:
    "The pool’s history did not arrive from the approval service. It is about 1 MB, so a slow or closed tunnel can stop it.",
  unreadable: "The approval service sent an incomplete history, so Cutout did not use it.",
  unchecked: "BNB Chain did not answer, so the pool’s history could not be checked. Cutout does not use it unchecked.",
  refused: "The contracts on BNB Chain do not recognise this history, so Cutout did not use it.",
  stale: "The approval service’s history is too old to continue from, so Cutout did not use it.",
  unstarted: "Part of the app did not download. Check your connection.",
};

function Explanation({ state }: { state: PoolState }) {
  switch (state.phase) {
    case "idle":
      return null;
    case "loading":
      return (
        <p>
          {STEPS[state.step]}{" "}
          <Elapsed since={state.startedAt} />
        </p>
      );
    case "ready":
      return (
        <p>
          Cutout rebuilt the pool’s two trees from its public history. The contracts on BNB Chain
          recognise both.
        </p>
      );
    case "failed":
      return <p>{FAILURES[state.reason]}</p>;
  }
}

function PoolFacts({ pool }: { pool: VerifiedPool }) {
  return (
    <dl className="facts">
      <div>
        <dt>Entries in the pool tree</dt>
        <dd>{count(pool.trees.state.leaves.length)}</dd>
      </div>
      <div>
        <dt>Entries in the key registry</dt>
        <dd>{count(pool.trees.keystore.leaves.length)}</dd>
      </div>
      <div>
        <dt>History up to block</dt>
        <dd>{count(pool.toBlock)}</dd>
      </div>
      <div>
        <dt>Confirmed on BNB Chain at block</dt>
        <dd>{count(pool.checkedAt)}</dd>
      </div>
    </dl>
  );
}
