// Spike: can the Nym mixnet (mix-fetch 3.1.2) reach every endpoint a Privacy Pools v2
// client on BNB Chain needs, reliably and fast enough? No funds, read-only calls.
// Usage: node spike.mjs [runs=20]
import { setupMixTunnel, mixFetch, getTunnelState, disconnectMixTunnel } from '@nymproject/mix-fetch';
import { writeFileSync } from 'node:fs';

const RUNS = Number(process.argv[2] ?? 20);
const POOL_VAULT = '0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed';
const RPC = 'https://bsc-rpc.publicnode.com';
const RELAYER = 'https://relayer-v2-prod-149184580131.us-east1.run.app/v1/details';
const ASP = 'https://api-v2.0xbow.io/public-key';
const ECHO = 'https://api.ipify.org?format=json';

const rpcBody = (method, params = []) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
});

let latestBlock = 0;
const targets = {
  echo_ip: { url: ECHO, init: {}, ok: (j) => typeof j.ip === 'string' },
  relayer_details: { url: RELAYER, init: {}, ok: (j) => Array.isArray(j.chains) && j.chains.some((c) => c.id === 56) },
  asp_public_key: { url: ASP, init: {}, ok: (j, t) => /^0x[0-9a-f]{64}/i.test(t) || !!j },
  rpc_block_number: { url: RPC, init: () => rpcBody('eth_blockNumber'), ok: (j) => typeof j.result === 'string' },
  rpc_get_logs: {
    url: RPC,
    init: () => rpcBody('eth_getLogs', [{ address: POOL_VAULT, fromBlock: '0x' + (latestBlock - 2000).toString(16), toBlock: 'latest' }]),
    ok: (j) => Array.isArray(j.result),
  },
};

async function call(fetchFn, name) {
  const t = targets[name];
  const init = typeof t.init === 'function' ? t.init() : t.init;
  const start = performance.now();
  try {
    const res = await fetchFn(t.url, { ...init, signal: AbortSignal.timeout(60_000) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    const ms = Math.round(performance.now() - start);
    const good = res.ok && t.ok(json ?? {}, text);
    if (name === 'rpc_block_number' && json?.result) latestBlock = parseInt(json.result, 16);
    return { name, ok: good, status: res.status, ms, sample: text.slice(0, 120) };
  } catch (e) {
    return { name, ok: false, status: 0, ms: Math.round(performance.now() - start), error: String(e?.message ?? e).slice(0, 200) };
  }
}

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
function summarize(rows) {
  const out = {};
  for (const name of Object.keys(targets)) {
    const r = rows.filter((x) => x.name === name);
    const ms = r.filter((x) => x.ok).map((x) => x.ms);
    out[name] = { ok: `${r.filter((x) => x.ok).length}/${r.length}`, p50_ms: ms.length ? pct(ms, 50) : null, p95_ms: ms.length ? pct(ms, 95) : null, max_ms: ms.length ? Math.max(...ms) : null,
      errors: r.filter((x) => !x.ok).map((x) => x.error ?? `HTTP ${x.status}: ${x.sample}`).slice(0, 3) };
  }
  return out;
}

const report = { started: new Date().toISOString(), runs: RUNS, node: process.version, package: '@nymproject/mix-fetch@3.1.2' };

// 1. Clearnet baseline (what every endpoint sees today)
const clear = [];
for (const name of Object.keys(targets)) clear.push(await call(fetch, name));
for (let i = 1; i < 5; i++) for (const name of Object.keys(targets)) clear.push(await call(fetch, name));
report.clearnet = summarize(clear);
// The machine's own IP is kept in memory only: never printed, never written to results.json.
const clearnetIp = JSON.parse(clear.find((x) => x.name === 'echo_ip' && x.ok)?.sample ?? '{}').ip;
for (const x of clear) if (x.name === 'echo_ip') delete x.sample;
console.log('clearnet', JSON.stringify(report.clearnet));

// 2. Tunnel bring-up (cold start)
let t0 = performance.now();
try {
  await setupMixTunnel({ connectTimeoutMs: 60_000 });
  report.tunnel_setup_ms = Math.round(performance.now() - t0);
  report.tunnel_state = await getTunnelState();
} catch (e) {
  report.tunnel_setup_error = String(e?.message ?? e);
  writeFileSync('results.json', JSON.stringify(report, null, 2));
  console.log('TUNNEL FAILED', report.tunnel_setup_error);
  process.exit(1);
}
console.log('tunnel up in', report.tunnel_setup_ms, 'ms', JSON.stringify(report.tunnel_state));

// 3. Warm-up request (first request pays DNS/TCP/TLS through the tunnel)
t0 = performance.now();
const warm = await call(mixFetch, 'echo_ip');
report.first_request = warm;
console.log('first request', JSON.stringify(warm));

// 4. N sequential calls per endpoint over the mixnet
const mixed = [];
const exitIps = new Set();
for (let i = 0; i < RUNS; i++) {
  for (const name of Object.keys(targets)) {
    const r = await call(mixFetch, name);
    if (name === 'echo_ip' && r.ok) exitIps.add(JSON.parse(r.sample).ip);
    mixed.push(r);
  }
  process.stdout.write(`run ${i + 1}/${RUNS} ` + mixed.slice(-5).map((x) => `${x.name}:${x.ok ? x.ms : 'FAIL'}`).join(' ') + '\n');
}
report.mixnet = summarize(mixed);
report.mixnet_exit_ip_count = exitIps.size;
report.ip_differs_from_clearnet = exitIps.size > 0 && !exitIps.has(clearnetIp);

// 5. A dependent "user action": relayer quote info -> ASP key -> block number -> logs scan, in series
const actions = [];
for (let i = 0; i < 5; i++) {
  const s = performance.now();
  const steps = [];
  for (const name of ['relayer_details', 'asp_public_key', 'rpc_block_number', 'rpc_get_logs']) steps.push(await call(mixFetch, name));
  actions.push({ ok: steps.every((x) => x.ok), total_ms: Math.round(performance.now() - s) });
}
report.sequential_user_action = actions;

report.finished = new Date().toISOString();
writeFileSync('results.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ mixnet: report.mixnet, exit_ip_count: report.mixnet_exit_ip_count, ip_differs: report.ip_differs_from_clearnet, actions }, null, 1));
await disconnectMixTunnel().catch(() => {});
process.exit(0);
