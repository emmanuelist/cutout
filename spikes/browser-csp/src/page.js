// Browser enforcement test for Cutout: mix-fetch under a strict Content-Security-Policy.
// Results land in window.__results (read by the test driver) and on the page.
import { setupMixTunnel, mixFetch, disconnectMixTunnel, getTunnelState } from "@nymproject/mix-fetch";

const R = (window.__results = { steps: [], violations: [], done: false });
const out = document.getElementById("out");
const log = (name, ok, detail = "") => {
  R.steps.push({ name, ok, detail, t: Math.round(performance.now()) });
  out.textContent += `${ok ? "PASS" : "FAIL"}  ${name}  ${detail}\n`;
};
document.addEventListener("securitypolicyviolation", (e) =>
  R.violations.push({ directive: e.effectiveDirective, blocked: e.blockedURI, disposition: e.disposition }));

const TARGETS = {
  rpc: { url: "https://bsc-rpc.publicnode.com", init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) } },
  asp: { url: "https://api-v2.0xbow.io/public-key", init: {} },
  relayer: { url: "https://relayer-v2-prod-149184580131.us-east1.run.app/v1/details", init: {} },
  echo: { url: "https://api.ipify.org?format=json", init: {} },
};
const params = new URLSearchParams(location.search);
const opts = { connectTimeoutMs: 60_000 };
if (params.get("gw")) opts.preferredGateway = params.get("gw");

async function directFetch(name) {
  const { url, init } = TARGETS[name];
  try { const r = await fetch(url, init); return `NOT BLOCKED (HTTP ${r.status})`; }
  catch (e) { return `blocked (${e.name})`; }
}

(async () => {
  const mode = params.get("mode") ?? "enforce";
  R.mode = mode;
  try {
    const t = performance.now();
    await setupMixTunnel(opts);
    log("tunnel up", (await getTunnelState()).state === "ready", `${((performance.now() - t) / 1000).toFixed(1)}s`);

    for (const name of ["echo", "rpc", "asp", "relayer"]) {
      const { url, init } = TARGETS[name];
      const t0 = performance.now();
      try {
        const r = await mixFetch(url, init);
        const body = await r.text();
        log(`mixnet ${name}`, r.ok, `HTTP ${r.status} ${Math.round(performance.now() - t0)} ms ${name === "rpc" ? body.slice(0, 60) : ""}`);
      } catch (e) { log(`mixnet ${name}`, false, String(e).slice(0, 120)); }
    }

    if (mode === "enforce") {
      for (const name of ["rpc", "asp", "relayer", "echo"]) {
        const res = await directFetch(name);
        log(`direct ${name} is blocked`, res.startsWith("blocked"), res);
      }
      // Other ways a library could leak: XHR, sendBeacon, WebSocket, image, iframe.
      const leaks = [];
      try { const x = new XMLHttpRequest(); x.open("GET", TARGETS.asp.url); x.send(); await new Promise((r) => { x.onloadend = r; }); leaks.push(`xhr status ${x.status}`); } catch (e) { leaks.push(`xhr ${e.name}`); }
      leaks.push(`beacon queued=${navigator.sendBeacon(TARGETS.asp.url, "x")}`);
      try { new WebSocket("wss://bsc-rpc.publicnode.com"); leaks.push("ws constructed"); } catch (e) { leaks.push(`ws ${e.name}`); }
      const img = new Image(); img.src = "https://api-v2.0xbow.io/pixel.png"; document.body.appendChild(img);
      await new Promise((r) => setTimeout(r, 3000));
      log("other request types attempted (see violations)", true, leaks.join("; "));

      await disconnectMixTunnel();
      const st = (await getTunnelState()).state;
      let after;
      try { await mixFetch(TARGETS.asp.url, {}); after = "mixFetch still worked"; } catch (e) { after = `mixFetch refused: ${String(e).slice(0, 80)}`; }
      log("after tunnel shutdown, no request goes out", after.startsWith("mixFetch refused"), `state=${st}; ${after}`);
    }
  } catch (e) {
    log("run aborted", false, String(e).slice(0, 200));
  }
  R.done = true;
})();
