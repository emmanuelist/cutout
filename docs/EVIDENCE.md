# Evidence

Every public claim, and the proof behind it. Proofs are append-only. Claims are re-checked
against live state before anything is published.

## Claims

| # | Claim (verbatim) | Appears in | Proof | Status | Checked |
|---|---|---|---|---|---|
| C-1 | No server sees both your IP and your withdrawal. | AGENTS.md (not yet public: README h1, repo description, form, video close) | E-001, E-002, E-003 cover parts; needs a BSC mainnet withdrawal from the deployed app, the CSP test on the deployed URL, artifacts preloaded, a wallet-free withdrawal, and the fail-closed test | unverified | 2026-12-20 |
| C-2 | Cutout — a Privacy Pools wallet for BNB Chain that sends every wallet request over the Nym mixnet. | AGENTS.md | needs the deployed app's routing report showing every wallet request over Nym on BSC (reworded, D-012) | unverified | 2026-12-20 |

Known qualifiers C-1 must carry (from the break test): Nym's entry gateway sees your IP but not the withdrawal; the deposit is public onchain by design and uses your wallet; Nym bootstrap (validator.nymtech.net) is a declared clearnet request; onchain amount and timing linkage is out of scope; Cutout protects the network layer, not the BN254 proof system.

## Proofs

| # | Date | Claim | Proof | Commit |
|---|---|---|---|---|
| E-001 | 2026-12-20 | Every Cutout dependency is reachable over Nym from Node: 20 runs × 5 endpoints (echo, 0xbow relayer, 0xbow ASP, BSC eth_blockNumber, BSC eth_getLogs on PoolVault), 100/100 OK; tunnel 15.7 s; 5 dependent 4-call actions all OK in 6.2–9.3 s | `docs/evidence/E-001-nym-20run.json` (IP-free summary; script `spikes/nym-connectivity/spike.mjs`) | first commit |
| E-002 | 2026-12-20 | Full Privacy Pools v2 flow on Sepolia with SDK 1.2.0, every RPC/ASP/relayer request over Nym: keystore registration, 0.001 ETH deposit, ASP approval, relayed withdrawal of exactly 0.0005 ETH to a fresh address, sent by the relayer | [withdrawal](https://sepolia.etherscan.io/tx/0x7ee19838d2e1dd87742e446f1a6f111c377ff85af2139972533393b1a85e07f9) · receipts `docs/evidence/E-002-sepolia-*.json` · script and logs `spikes/sepolia-gate/` | first commit |
| E-003 | 2026-12-20 | In Chrome under an enforced CSP, mix-fetch reaches BSC RPC, ASP and the production relayer; direct fetch, XHR, beacon, WebSocket and image requests to them are blocked; after shutdown nothing is sent; with no Nym hosts allowed the Web Worker cannot connect at all | `docs/evidence/E-003-browser-csp.md` · `spikes/browser-csp/` | first commit |
| E-004 | 2026-12-20 | The app scaffold passes the gate (lint with zero warnings, typecheck, 2 unit tests including the vendored SDK's Poseidon(1,2) against circomlibjs's reference vector, build) and the CSP suite in enforce mode: the production build serves the exact policy, loads with zero violations and zero page errors, and a direct `fetch` to an outside host is blocked before it leaves the page. Served without the policy, the same suite fails 2 of 4 tests | `apps/web/e2e/csp.spec.ts`, `apps/web/src/*.test.ts*`; [CI run 50621445448](https://github.com/emmanuelist/cutout/actions/runs/50621445448) | 7f3035f + fixes |
| E-005 | 2026-12-20 | Production on Vercel (https://cutout-zeta.vercel.app, deployed from `main` at ddceb18) serves the exact policy from `apps/web/src/csp.ts` as an enforced header, with the thesis in the server-delivered HTML; the CSP suite passes 4/4 against the deployed URL (`CUTOUT_URL=… pnpm test:e2e`); no sideways scroll at 375 or 1440 px. The CLI upload held only the allowlisted files (435; no `internal/`, env, keys, spikes or docs) | `vercel.json`, `.vercelignore`, `apps/web/src/csp.test.ts`; header capture in `docs/evidence/E-005-production-headers.txt` | ddceb18 |
| E-006 | 2026-12-20 | The vendored SDK runs in a production browser bundle (Chromium, Apple M4) under the enforced policy plus `'wasm-unsafe-eval'` and `worker-src blob:`, with zero violations. It creates a BNB Chain session (191 ms) while every RPC call is refused and no request leaves the page. It proves a deposit with the real ceremony circuit (250–390 ms over four runs); the proof verifies, commits to the expected note, and fails verification when a public signal is changed. Controls: without `'wasm-unsafe-eval'` the SDK fails to start; without `worker-src blob:` the proof never finishes | `apps/web/e2e/sdk.spec.ts`, `apps/web/src/circuits.test.ts`; run by CI | the commit that adds this row |
| E-007 | 2026-12-20 | The Nym tunnel runs in the deployed app (https://cutout-zeta.vercel.app at ff5012a, Chromium, enforced policy). In one test run it opened twice (27.0 s and 16.3 s, client download included the first time), read the latest BNB Chain block through Nym each time (140,458,483 and 140,458,530; 5.6 s and 4.7 s), and was closed and reopened without a page reload. The only outside HTTP host the page contacted was Nym's directory; gateway WebSockets are not visible to this check, only limited by the policy. No request leaves before the tunnel is opened. With the directory blocked, the app says "Nothing is sent." and can be reopened. All four pinned gateways have carried real requests. Upload measured on one client: about 98 KB/s with full decoy traffic, 18 KB/s in the lighter mode | `apps/web/e2e/tunnel.spec.ts` (`NYM_LIVE=full`, `CUTOUT_URL=…`); failure paths in `apps/web/src/net/tunnel.test.ts` | ff5012a |
| E-008 | 2026-12-20 | The deployed app (2c9f5e2) shows a live routing report. In one Chromium run with the lighter tunnel it opened twice (20.2 s, 12.4 s). Each time the report listed the request to bsc-rpc.publicnode.com with route "Nym mixnet", "Answered 200", its time (7.4 s, 6.1 s) and its start, and listed the site, Nym's directory and both entry gateways as direct. Rows come from the routed fetch's own records; directory and gateway rows come from what the client was told to do, because its own connections are not visible to the app. The same day the **full** tunnel opened but its request timed out in 3 of 3 runs on a line measured at 66 KB/s of upload, below the 98 KB/s it needs | `apps/web/e2e/tunnel.spec.ts` (`NYM_LIVE=light`), `apps/web/src/RoutingReport.test.tsx`, `apps/web/src/net/tunnel.test.ts` | 2c9f5e2 |
| E-009 | 2026-12-20 | The deployed app opens the tunnel on a real phone (Android, mobile data showing H+, lighter tunnel): 44.3 s to open, client load included, then BNB Chain block 140,460,349 read through Nym in 9.6 s. One run, reported by the builder with a screenshot | builder's screenshot, kept privately | 3146d33 |

### E-002 transactions (Sepolia)

| Step | Tx | Block | Sender |
|---|---|---|---|
| Keystore registration | 0x47528019895598d43d6aff666c604be3da051aea1d85ad9b48e1cd4bfaea82b4 | 12375340 | test wallet 0xfD0d…8031 |
| Keystore registration | 0x44623b6fcc95be1c47c74b1dad5dc70373b1e5dbaea72e3d747c2bc5855eaa18 | 12375342 | test wallet |
| Deposit 0.001 ETH | 0x4fb40a58929c2ff6c94a9cc99e6cb2d67c4a75d26c932b5d8a08782cac25ab0e | 12375345 | test wallet |
| Relayed withdrawal 0.0005 ETH | 0x7ee19838d2e1dd87742e446f1a6f111c377ff85af2139972533393b1a85e07f9 | 12375692 | relayer 0x4ba5…f1f7 |
