import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Elapsed } from "./Elapsed";
import { clock, count, seconds } from "./format";
import type { Cover, TunnelState } from "./net/tunnel";
import { tunnel } from "./net/tunnel";

type BlockRead =
  | { status: "reading" }
  | { status: "read"; block: bigint; at: Date; ms: number }
  | { status: "failed" };

/** Opens and closes the tunnel, and says what state it is in. */
export function TunnelControl() {
  const state = useSyncExternalStore(tunnel.subscribe, () => tunnel.state);
  const [lighter, setLighter] = useState(false);
  const canOpen = state.phase === "closed" || state.phase === "down";
  const cover: Cover = lighter ? "light" : "full";

  return (
    <section className="control" data-phase={state.phase} aria-labelledby="tunnel-state">
      <button
        type="button"
        className={canOpen ? undefined : "quiet"}
        onClick={() => {
          if (canOpen) void tunnel.open(cover);
          else tunnel.close();
        }}
      >
        {ACTION[state.phase]}
      </button>
      {canOpen && (
        <label className="lighter">
          <input
            type="checkbox"
            checked={lighter}
            onChange={(event) => {
              setLighter(event.target.checked);
            }}
          />
          Lighter tunnel, for slow connections
          {lighter && (
            <small>
              About 18 KB/s of upload, not 98. Someone watching your internet line could tell when
              you send a request, but not what or where.
            </small>
          )}
        </label>
      )}
      <div role="status">
        <h2 id="tunnel-state">{HEADING[state.phase]}</h2>
        <Explanation state={state} />
      </div>
    </section>
  );
}

export function TunnelFacts() {
  const state = useSyncExternalStore(tunnel.subscribe, () => tunnel.state);
  return (
    <div className="ledger-group tunnel" data-phase={state.phase}>
      <h3>Your connection</h3>
      {state.phase === "open" ? <OpenFacts state={state} /> : <p>{LEDGER[state.phase]}</p>}
    </div>
  );
}

const LEDGER = {
  closed: "The tunnel is closed, so nothing has been sent. Its button is at the top of the page.",
  opening: "The tunnel is opening. Nothing is sent until it is open.",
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
          {state.step === "loading"
            ? "Getting the Nym client, about 6 MB the first time."
            : `Connecting through ${state.gateway.host}. It can take a minute on a slow connection.`}{" "}
          <Elapsed since={state.startedAt} />
        </p>
      );
    case "open":
      return <p>Every wallet request now goes through it. If it drops, requests stop.</p>;
    case "down":
      return (
        <p>
          The tunnel is down: {plainReason(state.reason)} Cutout never falls back to a direct
          connection. If your connection is slow, try the lighter tunnel.
        </p>
      );
  }
}

function OpenFacts({ state }: { state: Extract<TunnelState, { phase: "open" }> }) {
  const [read, setRead] = useState<BlockRead>({ status: "reading" });

  const readBlock = useCallback(async () => {
    const started = performance.now();
    try {
      // viem loads only once there is a tunnel to use it with.
      const { bscClient } = await import("./chain");
      const block = await bscClient.getBlockNumber({ cacheTime: 0 });
      setRead({ status: "read", block, at: new Date(), ms: performance.now() - started });
    } catch {
      setRead({ status: "failed" });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set only after the await
    void readBlock();
  }, [readBlock]);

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
          {state.cover === "light" ? ", lighter" : ""}
        </dd>
      </div>
      <div>
        <dt>Latest BNB Chain block, read through the tunnel</dt>
        <dd aria-live="polite">
          {read.status === "reading" && "Reading…"}
          {read.status === "read" &&
            `${count(read.block)} at ${clock(read.at)}, in\u00a0${seconds(read.ms)}`}
          {read.status === "failed" &&
            (state.cover === "full"
              ? "No answer. Your connection may be too slow for the full tunnel. Close it and open the lighter one."
              : "No answer. The Nym exit may be overloaded. Close the tunnel and open it again.")}
        </dd>
      </div>
    </dl>
  );
}

function plainReason(reason: string): string {
  if (reason === "exit_silent") return "the Nym exit stopped answering.";
  if (reason.startsWith("task_")) return "the Nym client stopped.";
  if (reason.includes("did not download")) return "the Nym client took too long to download.";
  if (/timed out|in time/i.test(reason)) return "no gateway answered in time.";
  return "it could not connect.";
}
