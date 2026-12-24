import { useState, useSyncExternalStore } from "react";
import { requestLog } from "../net/requestLog";
import { tunnel, type TunnelState } from "../net/tunnel";
import { caption } from "./caption";
import type { SceneMode } from "./flights";
import { lenses } from "./lenses";
import { useScene } from "./useScene";
import "./scene.css";

const MODE = { closed: "replay", opening: "opening", open: "live", down: "down" } satisfies Record<
  TunnelState["phase"],
  SceneMode
>;
const VERDICT: Record<SceneMode, [string, string]> = {
  replay: ["Neither.", "Not the mix layers, not the exit."],
  opening: ["Not yet.", "Only the tunnel’s own test read goes first."],
  live: ["Neither.", "Not the mix layers, not the exit."],
  down: ["Nothing is sent.", "The tunnel is down, so requests stop here."],
};
const SEES_IP = [
  ["host", "Page host", "when the page loads"],
  ["dir", "Nym directory", "to open the tunnel"],
  ["gate", "Entry gateway", "sealed packets only"],
] as const;
const SEES_WITHDRAWAL = [
  ["rpc", "RPC", "pool reads"],
  ["asp", "Approval service", "approval lookups"],
  ["relayer", "Relayer", "amount, recipient, proof"],
  ["chain", "BNB Chain", "public by design"],
] as const;

/** The gateway in use, by its operator's domain. The full host is in the tunnel's facts and the report. */
const named = (host: string) =>
  SEES_IP.map(([id, name, what]) =>
    id === "gate" ? ([id, name, host.slice(host.indexOf(".") + 1)] as const) : ([id, name, what] as const),
  );

/**
 * Who sees what, drawn with light: amber is your IP, teal is the withdrawal side, and neither
 * crosses the glass. The lists are the same facts as text; the canvas is hidden from screen readers.
 */
export function Scene() {
  const state = useSyncExternalStore(tunnel.subscribe, () => tunnel.state);
  const mode = MODE[state.phase];
  const records = useSyncExternalStore(requestLog.subscribe, () => requestLog.records);
  const [paused, setPaused] = useState(false);
  const root = useScene(lenses, mode, paused);
  const [verdict, why] = VERDICT[mode];
  return (
    <section className="scene" data-mode={mode} aria-label="Who sees what">
      <div className="stage" ref={root}>
        <canvas aria-hidden="true" />
        <div className="ips">
          <p className="you">
            <i data-n="you" />
            You
          </p>
          <List title="See your IP" rows={"gateway" in state ? named(state.gateway.host) : SEES_IP} />
        </div>
        <div className="dark">
          <i data-n="m1" />
          <i data-n="m2" />
          <i data-n="m3" />
          <i data-n="exit" />
          <p className="verdict" data-n="verdict">
            <strong>{verdict}</strong>
            <span>{why}</span>
          </p>
        </div>
        <div className="wds">
          <List title="See the withdrawal side" rows={SEES_WITHDRAWAL} />
        </div>
      </div>
      <div className="caption">
        <p>
          {caption(mode, records)}
          <output data-fps hidden />
        </p>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setPaused(!paused);
          }}
        >
          {paused ? "Play" : "Pause"}
        </button>
      </div>
    </section>
  );
}

function List({ title, rows }: { title: string; rows: readonly (readonly [string, string, string])[] }) {
  return (
    <>
      <h3>{title}</h3>
      <ul>
        {rows.map(([id, name, what]) => (
          <li key={id}>
            <i data-n={id} />
            <b>{name}</b>
            <span>{what}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
