import { useState, useSyncExternalStore } from "react";
import { millis, plainReason } from "../format";
import { requestLog } from "../net/requestLog";
import { createRoutedFetch } from "../net/routedFetch";
import { tunnel } from "../net/tunnel";
import "./measure.css";
import { FLOWS, ROUNDS, seenIp, time, type Flow, type Timing } from "./flows";

type Side = { ip?: { ip: string } | { failed: string }; timings: Partial<Record<Flow["key"], Timing>> };
const EMPTY: Side = { timings: {} };

// The one place in Cutout that connects directly, on purpose, to show what the tunnel changes.
// This page's own policy allows only these hosts; the wallet page's policy refuses them all.
// eslint-disable-next-line no-restricted-globals -- the comparison needs the browser's direct path
const direct: typeof fetch = (input, init) => fetch(input, init);
const throughNym = createRoutedFetch(tunnel, requestLog);

/** Your IP and three real wallet requests, measured directly and through the Nym mixnet. */
export function Measure() {
  const state = useSyncExternalStore(tunnel.subscribe, () => tunnel.state);
  const phase = state.phase;
  const [lighter, setLighter] = useState(true);
  const [plain, setPlain] = useState<Side>(EMPTY);
  const [mixed, setMixed] = useState<Side>(EMPTY);
  const [running, setRunning] = useState<"direct" | "nym">();
  const [shown, setShown] = useState(false);

  const run = async (which: "direct" | "nym") => {
    setRunning(which);
    const send = which === "direct" ? direct : throughNym;
    const set = which === "direct" ? setPlain : setMixed;
    set(EMPTY);
    const ip = await seenIp(send);
    set((side) => ({ ...side, ip }));
    for (const flow of FLOWS) {
      const timing = await time(flow, send);
      set((side) => ({ ...side, timings: { ...side.timings, [flow.key]: timing } }));
    }
    setRunning(undefined);
  };

  const plainIp = plain.ip && "ip" in plain.ip ? plain.ip.ip : undefined;
  const mixedIp = mixed.ip && "ip" in mixed.ip ? mixed.ip.ip : undefined;

  return (
    <>
      <div className="measure-sides">
      <section className="step measure-step" data-side="direct" aria-labelledby="direct-title">
        <h2 id="direct-title">1. Directly</h2>
        <p>
          This connects straight to the four services in the table, so each one sees your IP. That is the
          point of the comparison. The wallet page never does this: its policy refuses every direct
          connection.
        </p>
        <button type="button" disabled={running !== undefined} onClick={() => void run("direct")}>
          {running === "direct" ? "Measuring directly…" : "Measure directly"}
        </button>
      </section>

      <section className="step measure-step" data-side="nym" aria-labelledby="nym-title">
        <h2 id="nym-title">2. Through Nym</h2>
        <p>
          The same requests through the Nym mixnet, the way the wallet sends them. Opening the tunnel
          downloads about 6 MB first.
        </p>
        {state.phase === "down" && (
          <p className="measure-down" role="alert">
            The tunnel is down: {plainReason(state.reason)} Nothing more is sent until you open it again.
          </p>
        )}
        {phase !== "open" && (
          <label className="lighter">
            <input
              type="checkbox"
              checked={lighter}
              onChange={(event) => {
                setLighter(event.target.checked);
              }}
            />
            Lighter tunnel, for slow connections
          </label>
        )}
        {phase === "open" ? (
          <button type="button" disabled={running !== undefined} onClick={() => void run("nym")}>
            {running === "nym" ? "Measuring through Nym…" : "Measure through Nym"}
          </button>
        ) : (
          <button type="button" disabled={phase === "opening"} onClick={() => void tunnel.open(lighter ? "light" : "full")}>
            {phase === "opening" ? "Opening the tunnel…" : phase === "down" ? "Open the tunnel again" : "Open the tunnel"}
          </button>
        )}
      </section>
      </div>

      <section className="report measure-results" aria-labelledby="results-title">
        <h2 id="results-title">What changed</h2>
        <div className="seen" role="status">
          <h3>The IP address an echo service saw</h3>
          <dl className="facts">
            <div>
              <dt>Directly</dt>
              <dd>{show(plain.ip, shown)}</dd>
            </div>
            <div>
              <dt>Through Nym</dt>
              <dd>{show(mixed.ip, shown)}</dd>
            </div>
          </dl>
          {plainIp && mixedIp && (
            <p className="verdict" data-same={plainIp === mixedIp || undefined}>
              {plainIp === mixedIp
                ? "The same address both ways: the tunnel did not hide your IP."
                : "Different: through Nym, the service saw a Nym exit, not you."}
            </p>
          )}
          {(plainIp ?? mixedIp) && (
            <button
              type="button"
              className="quiet"
              aria-pressed={shown}
              onClick={() => {
                setShown(!shown);
              }}
            >
              {shown ? "Hide the addresses" : "Show the addresses"}
            </button>
          )}
        </div>
        <table className="routes timings" role="table">
          <caption>
            Time for each request, the middle of {ROUNDS} tries each way
          </caption>
          <thead role="rowgroup">
            <tr role="row">
              {["Request", "Directly", "Through Nym", "Added by Nym"].map((name) => (
                <th key={name} role="columnheader" scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {FLOWS.map((flow) => (
              <tr key={flow.key} role="row">
                <th role="rowheader" scope="row">
                  {flow.name}
                  <small>{new URL(flow.url).host}, for {flow.use}</small>
                </th>
                <td role="cell" data-label="Directly" className="value">
                  {timing(plain.timings[flow.key])}
                </td>
                <td role="cell" data-label="Through Nym" className="value">
                  {timing(mixed.timings[flow.key])}
                </td>
                <td role="cell" data-label="Added by Nym" className="value">
                  {added(plain.timings[flow.key], mixed.timings[flow.key])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="measure-note">
          Nothing here is saved or sent anywhere: the addresses and times stay in this tab and are gone when
          you close it.
        </p>
      </section>
    </>
  );
}

function show(ip: Side["ip"], shown: boolean) {
  if (!ip) return <span className="unset">Not measured yet</span>;
  if ("failed" in ip) return <span className="unset">Not measured: {ip.failed}</span>;
  return shown ? ip.ip : <span className="unset">Hidden. Press “Show the addresses”.</span>;
}

function timing(value: Timing | undefined) {
  if (!value) return "—";
  return "ms" in value ? millis(value.ms) : `Failed: ${value.failed}`;
}

/** How much longer the request took through Nym, once both sides are measured. */
function added(plain: Timing | undefined, mixed: Timing | undefined) {
  if (!plain || !mixed || !("ms" in plain) || !("ms" in mixed)) return "—";
  const extra = mixed.ms - plain.ms;
  return extra >= 0 ? `+${millis(extra)}` : `−${millis(-extra)}`;
}
