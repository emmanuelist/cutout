import { useState, useSyncExternalStore } from "react";
import { Elapsed } from "./Elapsed";
import { clock, seconds } from "./format";
import { tryDirect, type BypassResult } from "./net/bypassCheck";
import { GATEWAYS, NYM_DIRECTORY } from "./net/gateways";
import { BSC_RPC } from "./net/probe";
import { LIMIT, requestLog, type RequestLog, type RequestRecord } from "./net/requestLog";
import { tunnel, type GatewayAttempt, type Tunnel } from "./net/tunnel";

const FIRST_SHOWN = 8;

type Props = { log?: RequestLog; via?: Pick<Tunnel, "attempts" | "subscribe"> };

/**
 * What left the browser, and which way. Requests come from the routed fetch's own records. Direct
 * connections are the declared exceptions (D-012).
 */
export function RoutingReport({ log = requestLog, via = tunnel }: Props) {
  const records = useSyncExternalStore(log.subscribe, () => log.records);
  const attempts = useSyncExternalStore(via.subscribe, () => via.attempts);

  return (
    <section id="report" className="report" aria-labelledby="report-title">
      <h2 id="report-title">Routing report</h2>
      <p>
        Every wallet request since you loaded this page, written down by the code that sends it. The
        list stays in this tab and shows hosts only, never what was asked.
      </p>
      <Through records={records} />
      <Direct attempts={attempts} />
      <p>
        Cutout cannot see inside the Nym client, so it lists the directory and gateways each time it
        tells the client to connect. Your browser blocks direct connections to everything except
        this site, the directory and {GATEWAYS.length} entry gateways.
      </p>
      <BypassCheck />
      <p>
        To see what the tunnel changes, the <a href="/measure.html">routing check</a> compares the IP an
        echo service sees, and the time of three wallet requests, with and without Nym.
      </p>
    </section>
  );
}

// The narrow layout changes how rows are displayed, which drops a table's built-in roles in some
// browsers. The explicit roles keep it a table for screen readers.
function Through({ records }: { records: readonly RequestRecord[] }) {
  const [all, setAll] = useState(false);
  if (records.length === 0) {
    return <p>No wallet requests yet. Opening the tunnel sends the first: the latest BNB Chain block.</p>;
  }
  const newestFirst = [...records].reverse();
  const shown = all ? newestFirst : newestFirst.filter(({ keepAlive }) => !keepAlive).slice(0, FIRST_SHOWN);
  return (
    <>
      <table className="routes through" role="table">
        <caption>Wallet requests: these hosts do not see your IP</caption>
        <thead role="rowgroup">
          <tr role="row">
            {["Host", "Route", "Status", "Took", "Started"].map((name) => (
              <th key={name} role="columnheader" scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {shown.map((record) => (
            <RequestRow key={record.id} record={record} />
          ))}
        </tbody>
      </table>
      <KeepAlive records={records} />
      {(all || records.length > shown.length) && (
        <button
          type="button"
          className="quiet"
          aria-expanded={all}
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? "Show fewer" : `Show all ${String(records.length)}`}
        </button>
      )}
      {records.length >= LIMIT && <p>Only the latest {LIMIT} requests are kept.</p>}
    </>
  );
}

/** The timed reads, in one line: listed one by one they would push the wallet's requests out of sight. */
function KeepAlive({ records }: { records: readonly RequestRecord[] }) {
  const reads = records.filter(({ keepAlive }) => keepAlive);
  const last = reads.at(-1);
  if (!last) return null;
  const failed = reads.filter(({ outcome }) => outcome.kind === "failed").length;
  return (
    <p>
      Small reads, sent only to keep the tunnel open: <span className="host">{last.host}</span>{" "}
      {reads.length === 1 ? "once, at" : `${String(reads.length)} times, last at`} {clock(last.startedAt)}
      {failed > 0 && `, ${String(failed)} without an answer`}.
    </p>
  );
}

function RequestRow({ record }: { record: RequestRecord }) {
  const { host, outcome, startedAt, ms, keepAlive } = record;
  const status = describe(outcome);
  return (
    <tr role="row">
      <th role="rowheader" scope="row">
        {host}
        {keepAlive && <small>keeps the tunnel open</small>}
      </th>
      <td role="cell" data-label="Route">
        {outcome.kind === "not-sent" ? "None" : "Nym mixnet"}
      </td>
      <td role="cell" data-label="Status">
        <span className={status.bad ? "bad" : undefined}>{status.word}</span>
        {status.detail && <small>{status.detail}</small>}
      </td>
      <td role="cell" data-label="Took" className="value">
        {outcome.kind === "not-sent" ? "–" : ms === undefined ? <Elapsed since={startedAt} /> : seconds(ms)}
      </td>
      <td role="cell" data-label="Started" className="value">
        {clock(startedAt)}
      </td>
    </tr>
  );
}

function describe(outcome: RequestRecord["outcome"]): { word: string; detail?: string; bad?: boolean } {
  switch (outcome.kind) {
    case "waiting":
      return { word: "Waiting" };
    case "answered":
      return outcome.status < 400
        ? { word: `Answered ${String(outcome.status)}` }
        : { word: `Refused ${String(outcome.status)}`, bad: true };
    case "failed":
      return { word: "Failed", detail: outcome.message, bad: true };
    case "not-sent":
      return { word: "Not sent", detail: "Nothing left this page.", bad: true };
  }
}

function Direct({ attempts }: { attempts: readonly GatewayAttempt[] }) {
  const gateways = new Map<string, { last: number; times: number }>();
  for (const { host, at } of attempts) {
    gateways.set(host, { last: at, times: (gateways.get(host)?.times ?? 0) + 1 });
  }
  const last = attempts.at(-1);
  const rows = [
    { host: location.host, what: "This site. It sent you the page and its files.", when: "On page load" },
    {
      host: new URL(NYM_DIRECTORY).host,
      what: "Nym’s directory. It lists the network’s nodes.",
      when: last ? used(last.at, attempts.length) : "Not contacted yet",
    },
    ...[...gateways].map(([host, { last: at, times }]) => ({
      host,
      what: "Entry gateway. It passes on sealed packets.",
      when: used(at, times),
    })),
  ];
  return (
    <table className="routes direct" role="table">
      <caption>Direct connections: these hosts can see your IP</caption>
      <thead role="rowgroup">
        <tr role="row">
          {["Host", "What it is", "Contacted"].map((name) => (
            <th key={name} role="columnheader" scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map(({ host, what, when }) => (
          <tr key={host} role="row">
            <th role="rowheader" scope="row">
              {host}
            </th>
            <td role="cell">{what}</td>
            <td role="cell">{when}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const used = (at: number, times: number) =>
  times === 1 ? clock(at) : `${String(times)} times, last at ${clock(at)}`;

/** Try to skip the tunnel, on demand, and show what the browser did with the request. */
function BypassCheck({ check = tryDirect }: { check?: () => Promise<BypassResult> }) {
  const [result, setResult] = useState<BypassResult | "trying">();
  const host = new URL(BSC_RPC).host;
  return (
    <div className="bypass" role="group" aria-labelledby="bypass-title">
      <h3 id="bypass-title">Try to skip the tunnel</h3>
      <p>
        Sends one plain request straight to <span className="host">{host}</span>, the way a wallet without Cutout would. Your browser
        should refuse it before anything leaves.
      </p>
      <button
        type="button"
        className="quiet"
        disabled={result === "trying"}
        onClick={() => {
          setResult("trying");
          void check().then(setResult);
        }}
      >
        {result === "trying" ? "Trying…" : result ? "Try again" : "Try a direct request"}
      </button>
      {result && result !== "trying" && (
        <p role="status" className="bypass-result" data-kind={result.kind}>
          {result.kind === "refused" ? (
            <>
              Refused by your browser ({result.directive}). Nothing left this page, so{" "}
              <span className="host">{host}</span> saw nothing.
            </>
          ) : result.kind === "sent" ? (
            <>
              It went through: <span className="host">{host}</span> answered {result.status} and saw your IP. Do not
              use Cutout until this is fixed.
            </>
          ) : (
            "The request failed, but your browser did not report a refusal, so this cannot be counted as blocked."
          )}
        </p>
      )}
    </div>
  );
}
