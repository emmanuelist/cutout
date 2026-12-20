// Cutout feasibility gate: a full Privacy Pools v2 deposit -> ASP approval -> relayed withdrawal on
// Sepolia, with every RPC / ASP / relayer request sent over the Nym mixnet.
// Resumable: progress lives in state.json; rerun to continue (e.g. while waiting for ASP approval).
// Usage: node run.mjs            (runs whatever phase is next)
//        WAIT_MIN=60 node run.mjs (how long to poll the ASP in this run; default 20 min)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// WORK_DIR: holds .key (a throwaway Sepolia key), artifacts/, notes/ and state.json. Never commit it.
// PP_SDK: path to privacy-pools-v2-monorepo/packages at sdk-1.2.0 (c06c4b9), with core-sdk and evm-sdk built.
// NYM_MIX_FETCH: path to @nymproject/mix-fetch 3.1.2's dist/index.js (e.g. ../nym-connectivity/node_modules/...).
const need = (k) => process.env[k] ?? (console.error(`set ${k}; see the header of run.mjs`), process.exit(64));
const HERE = need("WORK_DIR");
const REPO = need("PP_SDK");
const NYM = need("NYM_MIX_FETCH");

const sdk = await import(`${REPO}/evm-sdk/dist/index.js`);
const viem = await import(`${REPO}/evm-sdk/node_modules/viem/_esm/index.js`);
const { sepolia } = await import(`${REPO}/evm-sdk/node_modules/viem/_esm/chains/index.js`);
const { privateKeyToAccount } = await import(`${REPO}/evm-sdk/node_modules/viem/_esm/accounts/index.js`);
const { setupMixTunnel, mixFetch, disconnectMixTunnel } = await import(NYM);

// ---------- config (every value checked 2026-12-20; see docs/CONTEXT.md) ----------
const RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const ASP = "https://api-dev.0xbow.io";
const RELAYER_URL = "https://relayer-v2-testing-149184580131.us-east1.run.app";
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const DEPLOYMENT = {
  entrypointAddress: "0x3191ED61Bc961667f368600caf147F08CffA2559", // relayer /v1/details
  poolAddress: "0x4DECEef285a24CA05999870887C895042731D7cB",       // Entrypoint.poolVault()
  keystoreAddress: "0x5b8883a2F8339560d8ebFeaabf93Ce4e7056c4cA",   // PoolVault.keystore() — public contract address gitleaks:allow
  aspRegistryAddress: "0x836aCbf56832FD11492E4a4ba1BA40F6e361df66",// PoolVault.aspRegistry()
  relaySwapsAddress: "0x0000000000000000000000000000000000000000",
};
const DEPLOYMENT_BLOCK = viem.toHex(10956341n); // PoolVault proxy creation tx (Blockscout)
const DEPOSIT_WEI = 1_000_000_000_000_000n;     // 0.001 test ETH (pool minimum is 1 wei)
const WAIT_MIN = Number(process.env.WAIT_MIN ?? 20);

// ---------- state ----------
const STATE = join(HERE, "state.json");
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { phases: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- routing: every request is labelled; nothing leaves on the clearnet unlabelled ----------
const clearFetch = globalThis.fetch.bind(globalThis);
const routes = [];
const hostOf = (u) => { try { return new URL(typeof u === "string" ? u : u.url ?? String(u)).host; } catch { return String(u).slice(0, 40); } };
function record(via, input, init, ms, status) {
  routes.push({ via, host: hostOf(input), method: (init?.method ?? input?.method ?? "GET").toUpperCase(), ms, status });
}
async function viaMixnet(input, init, attempt = 0) {
  const t = Date.now();
  if (globalThis.TRACE) log(`  > ${(init?.method ?? "GET")} ${hostOf(input)}${new URL(typeof input === "string" ? input : input.url).pathname.slice(0, 48)}`);
  try { const r = await mixFetch(input, init); record("mixnet", input, init, Date.now() - t, r.status); if (globalThis.TRACE) log(`  < ${r.status} ${hostOf(input)} ${Date.now() - t} ms`); return r; }
  catch (e) {
    const ms = Date.now() - t;
    record("mixnet", input, init, ms, `ERR ${e.message?.slice(0, 60)}`);
    // A pooled connection the server already closed fails instantly, before the request is written.
    if (attempt === 0 && ms < 1000 && /operation was canceled/.test(e.message ?? "")) {
      log(`  retrying ${hostOf(input)} once: stale connection (${ms} ms)`);
      return viaMixnet(input, init, 1);
    }
    throw e;
  }
}
// mix-tunnel's own wasm calls global fetch to reach Nym's directory; those (and only those) go direct.
globalThis.fetch = async (input, init) => {
  const stack = new Error().stack ?? "";
  if (stack.includes("mix-tunnel") || stack.includes("mix-fetch")) {
    const t = Date.now(); const r = await clearFetch(input, init);
    record("clearnet:nym-bootstrap", input, init, Date.now() - t, r.status); return r;
  }
  return viaMixnet(input, init);
};

// ---------- main ----------
const key = readFileSync(join(HERE, ".key"), "utf8").trim();
const account = privateKeyToAccount(key);
log("test wallet", account.address);

const t0 = Date.now();
await setupMixTunnel({ connectTimeoutMs: 60_000 });
log(`mixnet tunnel up in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

// IP check without printing or storing either address.
let ipDiffers = "unchecked";
try {
  const ipClear = (await (await clearFetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(20_000) })).json()).ip;
  record("clearnet:ip-check", "https://api.ipify.org", {}, 0, 200);
  const ipMix = (await (await viaMixnet("https://api.ipify.org?format=json")).json()).ip;
  ipDiffers = ipClear !== ipMix;
} catch (e) { log("IP check skipped:", e.message); }
log(`exit IP differs from this machine's IP: ${ipDiffers}`);

const transport = viem.http(RPC, { fetchFn: viaMixnet, timeout: 90_000, retryCount: 2 });
const publicClient = viem.createPublicClient({ chain: sepolia, transport, pollingInterval: 4_000 });
const walletClient = viem.createWalletClient({ account, chain: sepolia, transport });

const bal = await publicClient.getBalance({ address: account.address });
log(`balance ${viem.formatEther(bal)} SepoliaETH`);
if (bal < DEPOSIT_WEI * 2n) { log("NOT FUNDED: need at least 0.002 SepoliaETH. Stopping."); await finish(1); }

const signature = await account.signMessage({ message: "cutout sepolia gate key derivation" });
const keys = { ...new sdk.CryptoService().deriveKeysFromSignature({
  signature, signerAddress: account.address, revocableKeyIndex: "0x0",
  addressHash: viem.keccak256(viem.toBytes(account.address)),
}), revocableKeyIndex: "0x0" };

const details = await (await viaMixnet(`${RELAYER_URL}/v1/details`)).json();
const chainCfg = details.chains.find((c) => c.id === 11155111);
const relayerInfo = { name: "0xbow testing relayer", url: RELAYER_URL, chainId: 11155111, chainType: "evm",
  status: "active", address: chainCfg.relayerAddress, processorAddress: chainCfg.contracts.relay };
const httpClient = new sdk.HTTPClient({ timeout: Number(process.env.HTTP_TIMEOUT_MS ?? 240_000), retryAttempts: 0 }); // no retries on relay POSTs

// Seed the state and keystore trees from the ASP snapshot instead of scanning logs since deployment
// (the public RPC has pruned that history). Trust check: both snapshot roots must be known onchain.
const snapT = Date.now();
const SNAP_CACHE = join(HERE, "snapshot-cache.json");
let snap = existsSync(SNAP_CACHE) ? JSON.parse(readFileSync(SNAP_CACHE, "utf8")) : null;
if (snap) log(`using cached snapshot (block ${snap.poolState.blockNumber}); verifying roots onchain`);
else { snap = await (await viaMixnet(`${ASP}/11155111/public/event-snapshot/payload?entrypoint=${DEPLOYMENT.entrypointAddress}`)).json(); writeFileSync(SNAP_CACHE, JSON.stringify(snap)); }
const toLeaves = (rows) => { const a = []; for (const r of rows) a[Number(r.leafIndex)] = viem.toHex(BigInt(r.leaf), { size: 32 }); return a; };
const stateLeaves = toLeaves(snap.leaves), keystoreLeaves = toLeaves(snap.keystoreLeaves);
const ps = snap.poolState;
const known = async (addr, root) => publicClient.readContract({ address: addr, abi: [{ type: "function", name: "isKnownRoot", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "bool" }] }], functionName: "isKnownRoot", args: [BigInt(root)] });
const okState = await known(DEPLOYMENT.poolAddress, ps.stateRoot), okKs = await known(DEPLOYMENT.keystoreAddress, ps.keystoreRoot);
if (!okState || !okKs || stateLeaves.length !== Number(ps.stateLeafCount) || stateLeaves.includes(undefined) || keystoreLeaves.includes(undefined)) {
  throw new Error(`snapshot failed verification: stateRootKnown=${okState} keystoreRootKnown=${okKs} leaves=${stateLeaves.length}/${ps.stateLeafCount}`);
}
const seedBlock = BigInt(ps.blockNumber);
log(`snapshot over mixnet in ${((Date.now() - snapT) / 1000).toFixed(1)}s: ${stateLeaves.length} state + ${keystoreLeaves.length} keystore leaves at block ${seedBlock}; both roots known onchain`);
const baseAsp = new sdk.HttpASPDataProvider({ aspUrl: ASP, chainId: 11155111, entrypointAddress: DEPLOYMENT.entrypointAddress, httpClient });
let leavesCache = null; let parsedSnapshot = null; // { root, leaves }
const aspProvider = new Proxy(baseAsp, { get(target, prop) {
  if (prop === "getEventSnapshot") return async () => (parsedSnapshot ??= await target.getEventSnapshot.call(target));
  if (prop === "getLeaves") return async () => {
    const root = await target.getRoot();
    if (leavesCache?.root === root) return leavesCache.leaves;
    const t = Date.now(); const leaves = await target.getLeaves();
    leavesCache = { root, leaves }; log(`  ASP approved list fetched over mixnet: ${leaves.length} leaves in ${((Date.now() - t) / 1000).toFixed(1)}s`);
    return leaves;
  };
  const v = target[prop]; return typeof v === "function" ? v.bind(target) : v;
} });
mkdirSync(join(HERE, "notes"), { recursive: true });
const session = await sdk.PoolSessionBuilder.fromConfig({
  chainId: 11155111, deployment: DEPLOYMENT, rpcUrl: RPC,
  ownerAddress: account.address, protocolKeys: keys,
  circuitArtifactsDir: join(HERE, "artifacts"),
  relayers: [relayerInfo],
  persistentStorage: { type: "file", dirPath: join(HERE, "notes") },
  walletInteractor: { type: "viem", walletClient },
  deploymentBlock: DEPLOYMENT_BLOCK,
  stateLeafCacheSeed: { toBlock: seedBlock, leaves: stateLeaves },
  keystoreLeafCacheSeed: { toBlock: seedBlock, leaves: keystoreLeaves },
})
  .withRpcInteractor(new sdk.ViemRPCInteractor({ publicClient }))
  .withHttpClient(httpClient)
  .withAspDataProvider(aspProvider)
  .create();
log("session created");

async function step(name, fn) {
  if (state.phases[name]?.done) { log(`skip ${name} (done earlier)`); return state.phases[name]; }
  const t = Date.now(); log(`-> ${name}`);
  const out = await fn();
  state.phases[name] = { done: true, ms: Date.now() - t, at: new Date().toISOString(), ...out }; save();
  log(`ok ${name} in ${((Date.now() - t) / 1000).toFixed(1)}s`, JSON.stringify(out));
  return state.phases[name];
}

try {
  await step("register_keystore", async () => {
    const receipts = await session.registerKeystore();
    return { txs: receipts.map((r) => r.txHash) };
  });

  const dep = await step("deposit", async () => {
    const fromBlock = viem.toHex(await publicClient.getBlockNumber());
    const prepared = await session.prepareDeposit({ tokenId: NATIVE, value: viem.toHex(DEPOSIT_WEI) });
    const receipt = await session.executeDeposit(prepared);
    if (!receipt.status) throw new Error(`deposit reverted ${receipt.txHash}`);
    return { tx: receipt.txHash, commitment: prepared.pendingNote.commitment, fromBlock };
  });

  await step("asp_approval", async () => {
    const until = Date.now() + WAIT_MIN * 60_000; let n = 0;
    while (true) {
      await session.discoverNotes({ fromBlock: dep.fromBlock });
      const note = (await session.exportAccount()).notes.find((x) => x.commitment === dep.commitment);
      log(`  poll ${++n}: note status ${note?.status ?? "not found"}`);
      if (note?.status === "ACTIVE") return { polls: n, approvedAfterDepositMin: ((Date.now() - Date.parse(state.phases.deposit.at)) / 60_000).toFixed(1) };
      if (Date.now() > until) { log(`still pending after ${WAIT_MIN} min this run; rerun later to keep waiting`); await finish(2); }
      await new Promise((r) => setTimeout(r, 60_000));
    }
  });

  await step("relayed_withdraw", async () => {
    const recipient = privateKeyToAccount(viem.keccak256(viem.toBytes(key + ":recipient"))).address;
    const amount = DEPOSIT_WEI / 2n; // leave headroom for the relayer fee; change stays in the pool
    log("  warming: ASP approved list + state sync before asking for a quote");
    await aspProvider.getLeaves();
    await session.discoverNotes({ fromBlock: viem.toHex(seedBlock) });
    globalThis.TRACE = true;
    const quoteAt = Date.now();
    const interactor = new sdk.RelayerInteractor({ relayers: [relayerInfo], httpClient, addressSchema: sdk.AddressSchema });
    const quote = await interactor.getWithdrawalQuote(relayerInfo, {
      asset: NATIVE, commit: true, recipient, extraGas: false, amount: amount.toString(),
    });
    const before = await publicClient.getBalance({ address: recipient });
    const receipt = await session.relayWithdraw({
      inputCommitments: [dep.commitment], amount: viem.toHex(amount), tokenId: NATIVE,
      recipientAddress: recipient, selectedQuote: { relayerInfo, quote },
    });
    log(`  quote -> receipt: ${((Date.now() - quoteAt) / 1000).toFixed(1)}s`);
    if (!receipt.status) throw new Error(`withdraw reverted ${receipt.txHash}`);
    const after = await publicClient.getBalance({ address: recipient });
    return { tx: receipt.txHash, recipient, received: (after - before).toString(), requested: amount.toString() };
  });
  await finish(0);
} catch (e) {
  log("FAILED:", e?.name, e?.message);
  state.lastError = { at: new Date().toISOString(), name: e?.name, message: String(e?.message).slice(0, 2000) }; save();
  await finish(1);
}

async function finish(code) {
  const summary = {};
  for (const r of routes) {
    const k = `${r.via} ${r.host}`;
    summary[k] ??= { calls: 0, errors: 0, ms: [] };
    summary[k].calls++; if (String(r.status).startsWith("ERR") || r.status >= 400) summary[k].errors++; summary[k].ms.push(r.ms);
  }
  const errs = [...new Set(routes.filter((r) => String(r.status).startsWith("ERR") || r.status >= 400).map((r) => `${r.host} ${r.method} ${r.status} after ${r.ms} ms`))];
  if (errs.length) { console.log("\nERRORS"); errs.slice(0, 15).forEach((e) => console.log("  " + e)); }
  console.log("\nROUTING REPORT (this run)");
  for (const [k, v] of Object.entries(summary)) {
    const s = v.ms.sort((a, b) => a - b); const p50 = s[Math.floor(s.length / 2)];
    console.log(`  ${k.padEnd(70)} calls ${String(v.calls).padStart(4)}  errors ${v.errors}  p50 ${p50} ms`);
  }
  state.runs ??= [];
  state.runs.push({ at: new Date().toISOString(), exit: code, ipDiffers, routes: summary });
  save();
  await disconnectMixTunnel().catch(() => {});
  process.exit(code);
}
