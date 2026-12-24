import { useState, useSyncExternalStore } from "react";
import { useAwake } from "./awake";
import { CoverChoice } from "./CoverChoice";
import { Elapsed } from "./Elapsed";
import { clock, count, plainReason, seconds } from "./format";
import { latestBlock, type LatestBlock } from "./net/probe";
import { tunnel, type Cover, type Tunnel, type TunnelState } from "./net/tunnel";

/** Opens and closes the tunnel, and says what state it is in. */
export function TunnelControl({ via = tunnel }: { via?: Pick<Tunnel, "state" | "subscribe" | "open" | "close"> }) {
  const state = useSyncExternalStore(via.subscribe, () => via.state);
  const [cover, setCover] = useState<Cover>("light");
  const canOpen = state.phase === "closed" || state.phase === "down";
  useAwake(state.phase === "opening");

  return (
    <section className="control" data-phase={state.phase} aria-labelledby="tunnel-state">
      <button
        type="button"
        className={canOpen ? undefined : "quiet"}
        onClick={() => {
          if (canOpen) void via.open(cover);
          else via.close();
        }}
      >
        {ACTION[state.phase]}
      </button>
      <CoverChoice cover={"cover" in state ? state.cover : cover} onChange={setCover} disabled={!canOpen} />
      <div role="status">
        <h2 id="tunnel-state">{HEADING[state.phase]}</h2>
        <Explanation state={state} />
      </div>
    </section>
  );
}

type FactsProps = { via?: Pick<Tunnel, "state" | "subscribe">; latest?: Pick<LatestBlock, "read" | "subscribe"> };

export function TunnelFacts({ via = tunnel, latest = latestBlock }: FactsProps) {
  const state = useSyncExternalStore(via.subscribe, () => via.state);
  return (
    <div className="ledger-group tunnel" data-phase={state.phase}>
      <h3>Your connection</h3>
      {state.phase === "open" ? <OpenFacts state={state} latest={latest} /> : <p>{LEDGER[state.phase]}</p>}
    </div>
  );
}

const LEDGER = {
  closed: "The tunnel is closed, so nothing has been sent. Its button is at the top of the page.",
  opening: "The tunnel is opening. Until it is open, only its own small test read goes through.",
  down: "The tunnel is down, so nothing is sent. Open it again at the top of the page.",
} satisfies Record<Exclude<TunnelState["phase"], "open">, string>;

const HEADING = {
  closed: "Tunnel closed.",
  opening: "Opening the tunnel…",
  open: "Tunnel open.",
  down: "Nothing is sent.",
} satisfies Record<TunnelState["phase"], string>;

const ACTION = {
  closed: "Open the tunnel",
  opening: "Cancel",
  open: "Close the tunnel",
  down: "Open it again",
} satisfies Record<TunnelState["phase"], string>;

const OPENING = {
  loading: () => "Getting the Nym client, about 6 MB the first time.",
  connecting: (host) => `Connecting through ${host}. It can take a minute on a slow connection.`,
  checking: (host) => `Connected through ${host}. Waiting for a first answer to come back.`,
} satisfies Record<Extract<TunnelState, { phase: "opening" }>["step"], (host: string) => string>;

function Explanation({ state }: { state: TunnelState }) {
  switch (state.phase) {
    case "closed":
      return (
        <p>
          Opening it shows your IP to Nym’s directory and an entry gateway, never where your requests
          go. It downloads about 6 MB first.
        </p>
      );
    case "opening":
      return (
        <p>
          {OPENING[state.step](state.gateway.host)}{" "}
          <Elapsed since={state.startedAt} />
        </p>
      );
    case "open":
      return <p>Every wallet request now goes through it. If it drops, requests stop.</p>;
    case "down":
      return (
        <p>
          The tunnel is down: {plainReason(state.reason)} Cutout never falls back to a direct
          connection.
        </p>
      );
  }
}

function OpenFacts({ state, latest }: { state: Extract<TunnelState, { phase: "open" }> } & Required<Pick<FactsProps, "latest">>) {
  const read = useSyncExternalStore(latest.subscribe, () => latest.read);
  return (
    <dl className="facts">
      <div>
        <dt>Entry gateway, sees your IP</dt>
        <dd>{state.gateway.host}</dd>
      </div>
      <div>
        <dt>Opened in</dt>
        <dd>
          {seconds(state.openedInMs)}
          {state.cover === "full" ? ", with constant cover traffic" : ""}
        </dd>
      </div>
      <div>
        <dt>Latest BNB Chain block, read through the tunnel</dt>
        <dd>
          {read
            ? `${count(read.block)} at ${clock(read.at)}, in\u00a0${seconds(read.ms)}`
            : "Not read yet. It is read again whenever the tunnel is quiet."}
        </dd>
      </div>
    </dl>
  );
}
