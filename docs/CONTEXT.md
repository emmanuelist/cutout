# Context

Verified facts about everything this project depends on. Each entry says how it was
verified, so no session has to re-derive it or trust training data. Read before
touching an integration.

## Platforms and environments

| Name | Kind | ID | Endpoint | Explorer | Verified |
|---|---|---|---|---|---|
| BNB Smart Chain | EVM chain | 56 | `https://bsc-rpc.publicnode.com` (serves eth_getLogs for ~10,000 recent blocks; older needs an archive token) | bscscan.com | eth_getLogs probes 2026-12-20 |
| Ethereum Sepolia | EVM testnet | 11155111 | `https://ethereum-sepolia-rpc.publicnode.com` (old logs pruned: "pruned history unavailable") | sepolia.etherscan.io | E-002, 2026-12-20 |
| 0xbow ASP (production) | HTTP API | serves chain 56 | `https://api-v2.0xbow.io` | — | E-001; snapshot + leaves fetched 2026-12-20 |
| 0xbow ASP (dev) | HTTP API | serves Sepolia | `https://api-dev.0xbow.io` | — | E-002 |
| 0xbow relayer (production) | HTTP API | chain 56 | `https://relayer-v2-prod-149184580131.us-east1.run.app` | — | E-001, E-003 |
| 0xbow relayer (testing) | HTTP API | Sepolia (and others) | `https://relayer-v2-testing-149184580131.us-east1.run.app` | — | E-002 |
| Nym directory | HTTP API (clearnet bootstrap) | — | `https://validator.nymtech.net` | — | E-003 network log |

## SDKs and APIs

| Package / API | Pinned version | Calls we use | Verified in |
|---|---|---|---|
| Privacy Pools evm-sdk + core-sdk | 1.2.0, sdk-1.2.0 @ c06c4b9 (vendored, not on npm) | `PoolSessionBuilder.fromConfig({ chainId, deployment, rpcUrl, ownerAddress, protocolKeys, circuitArtifactsDir, relayers, persistentStorage, walletInteractor, deploymentBlock, stateLeafCacheSeed, keystoreLeafCacheSeed })` · `.withRpcInteractor(new ViemRPCInteractor({ publicClient }))` · `.withHttpClient(new HTTPClient({ timeout, retryAttempts }))` · `.withAspDataProvider(p)` · `session.registerKeystore()` · `prepareDeposit({ tokenId, value })` · `executeDeposit(prepared)` · `discoverNotes({ fromBlock })` · `exportAccount().notes` · `relayWithdraw({ inputCommitments, amount, tokenId, recipientAddress, selectedQuote })` · `new RelayerInteractor({ relayers, httpClient, addressSchema: AddressSchema }).getWithdrawalQuote(info, { asset, commit: true, recipient, extraGas: false, amount })` · `new CryptoService().deriveKeysFromSignature({ signature, signerAddress, revocableKeyIndex, addressHash })` · `PoseidonHashService.create()` | vendored source; exercised in `spikes/sepolia-gate/run.mjs` (E-002) |
| @nymproject/mix-fetch | 3.1.2 (mix-tunnel 0.3.7) | `setupMixTunnel({ connectTimeoutMs, preferredGateway, storagePassphrase })` · `mixFetch(url, init)` · `getTunnelState()` · `disconnectMixTunnel()` | `node_modules/@nymproject/mix-tunnel/dist/esm/types.d.ts`; E-001, E-003 |
| viem | 2.45.3 (the SDK's exact pin) | `http(url, { fetchFn, timeout })` · `createPublicClient` · `createWalletClient` | E-002 |
| ASP HTTP | — | `/association-set/root?chainId&entrypoint` · `/association-set/leaves?chainId&entrypoint` · `/{chainId}/public/event-snapshot/payload?entrypoint` · `/labels/{labelHash}/status` · `/public-key` | vendored `HttpASPDataProvider.ts`; live calls 2026-12-20 |
| Relayer HTTP | — | `GET /v1/details` · `POST /v1/quote/evm/{chainId}/receive` · `POST /v1/relay/evm/{chainId}/withdrawal` | E-002 call timeline |

## Contracts we call

| Name | Address | Source of address | Verified how |
|---|---|---|---|
| BSC Entrypoint | 0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3 | docs.privacypools.com/deployments/bnb | `poolVault()` → PoolVault below (cast, 2026-12-20) |
| BSC PoolVault | 0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed | docs + Entrypoint | `keystore()`, `aspRegistry()` read onchain |
| BSC Keystore | 0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71 | PoolVault.keystore() | onchain read |
| BSC ASPRegistry | 0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0 | PoolVault.aspRegistry() | onchain read |
| BSC PrivacyPoolRelay | 0x01a8Fa4dbb60187aD8d3c3d08E7Fb8C14198A461 | docs; production relayer `/v1/details` (`contracts.relay`) | 6,697 bytes of code; `ENTRYPOINT()` returns the BSC Entrypoint (cast, 2026-12-21) |
| BSC RelaySwaps | docs say 0xd0395c08DD8eA7671a7A65bDca8E473e8E8260a8; the team's own test file says 0x5936aEfB2134550F3f526d65E984620582D270E7 | docs; production relayer `/v1/details` agrees with the docs (2026-12-20) | unverified onchain; not needed for withdrawals |
| BSC native asset config | `assets(0xEeee…EEeE)` = enabled, min 0.02 BNB, vetting fee 0, max relay fee 2 BNB | Entrypoint | cast, 2026-12-20 |
| BSC token asset configs | `assets(token)`: **USDT (0x55d3…7955) is switched off for deposits**; FDUSD (0xc5f0…6409), U (0xcE24…6666) and ppUSDT (0x6C17…64C2) are on, min 10 and max relay fee 1,200 of each | Entrypoint | cast at block 141,219,839, 2026-12-24 |
| Sepolia Entrypoint (testing relayer's) | 0x3191ED61Bc961667f368600caf147F08CffA2559 | relayer `/v1/details` | onchain; native min 1 wei |
| Sepolia PoolVault | 0x4DECEef285a24CA05999870887C895042731D7cB (deployed block 10956341) | Entrypoint.poolVault(); Blockscout creation tx | E-002 |
| Sepolia Keystore | 0x5b8883a2F8339560d8ebFeaabf93Ce4e7056c4cA | PoolVault.keystore() | E-002 |
| Sepolia ASPRegistry | 0x836aCbf56832FD11492E4a4ba1BA40F6e361df66 | PoolVault.aspRegistry() | E-002 |
| Sepolia relay contract / relayer EOA | 0x87a5BFbAd7cA6B1FF3d9E631877B5930f17C24B0 / 0x4Ba5fF376865b370790A56276C63e7984DCFf1f7 | `/v1/details` | E-002 withdrawal receipt |

Note: the SDK's built-in Sepolia table (`DEPLOYMENTS`, "v9", Entrypoint 0xEB3e…ca9a) is a different deployment from the one the testing relayer serves. Always pass `deployment` explicitly.

## Traps

- The SDK's chain allowlist (`SUPPORTED_CHAIN_IDS`: Sepolia, Arbitrum, Base) is enforced only in `ViemRPCInteractor.create` when `chain` is passed. Build the interactor with `new ViemRPCInteractor({ publicClient })` and pass `deployment` explicitly; the team's own BSC mainnet test does the same. (vendored `ViemRPCInteractor.ts`, `schemas/RPCInteractor.ts`)
- `PoolSessionBuilder` refuses `aspUrl` together with `withAspDataProvider`: pass one. (E-002 run 7)
- Relayer quotes expire 60 s after issue. Anything slow (ASP approved list, state sync, proof) must happen before the quote. (E-002 run 5: refused with `FeeCommitmentExpired` after 137 s)
- Over Nym, the SDK marks an approved note `PENDING` until its approved-list download succeeds ("Unreadable evidence keeps the note PENDING"). (E-002 run 1; `PoolSessionNoteDiscovery.ts`)
- The ASP approved list holds label **hashes** (Poseidon of the label). `/labels/{x}/status` expects the hash; the raw label returns `"unknown"`.
- The production ASP snapshot has no `poolState`; verify with the last leaf's `root`. Sizes 2026-12-20: BSC snapshot 1.03 MB, approved list 127 KB; Sepolia snapshot 4.9 MB, list 0.7 MB.
- The approved list's computed root equals `latestASPRoot()` on the Sepolia ASPRegistry (8,936 leaves). The SDK's own root computation blocks the main thread for about 0.9 s on a laptop, so the app hashes in short slices. (2026-12-20)
- Nym's mix-fetch 3.1.2 always sends `Accept-Encoding: identity` and drops any other value, so nothing arrives compressed. (its README; seen in the browser 2026-12-20)
- PoolVault's `ragequit` checks neither approval nor pause; it needs the caller to be the deposit's owner and a keystore root that is current or superseded less than 1,200 s ago (`keystoreRootLiveness`, both chains). (PoolVault.sol, Keystore.sol, cast, 2026-12-20)
- Sepolia's public RPC refuses log ranges of 50,000 blocks; 10,000 works.
- **Both free RPCs keep receipts for only about 10,000 blocks**, about 75 minutes on BNB Chain and 33 hours on Sepolia (9,500 blocks old: answered; 12,000: not; around 10,500 it varies on BNB Chain, E-030). After that `eth_getTransactionReceipt` is refused on BNB Chain (HTTP 403, "Archive requests require a personal token") and answers `null` on Sepolia, as if the transaction were not mined. `eth_getTransactionByHash` still answers on both, with the block. (2026-12-24)
- Gas on Sepolia: deposit 883,294; ragequit 823,108 and 840,598. BNB Chain gas price 0.05 gwei, native minimum 0.02 BNB, vetting fee 0. (2026-12-20)
- Sepolia approval times seen: under 3 min (E-028), 4.2 min (E-014) and at most 50 min (E-002). BNB Chain: at most 27 min, once (E-024).
- mix-fetch throughput measured ~12 KB/s for large bodies (4.9 MB in 407 s). A first request to a new host costs 9–23 s.
- `hyper error: operation was canceled` within ~1 ms = a pooled connection the server already closed; the request was not sent. Retry once. (E-002 runs 3, 5, 8)
- A Nym exit can be dead (every request times out) while the internet is fine. Rebuild the tunnel. (E-002 run 6)
- **A Nym exit forgets a client that sends it nothing for 60 s**, checked every 10 s, and never says so: later packets are dropped and the client still reports "ready". The constant is `CLIENT_MIXNET_INACTIVITY_TIMEOUT` in `service-providers/ip-packet-router/src/constants.rs`, the same at releases v2026.14, v2026.20 and v2026.24 (read 2026-12-24). mix-tunnel 0.3.7 has no keep-alive of its own; only a pooled connection that is still open sends anything (about every 10 s), so a tunnel dies about a minute after its last connection closes. (E-026, D-033)
- Chrome slows a hidden page's timers to one a second, later one a minute, but not a worker's. Time anything a hidden tab needs from a worker. (D-033)
- The SDK's default HTTP timeout (15 s) retries POST relay and can re-submit a landed transaction (the team's own test notes). Use `retryAttempts: 0` and a long timeout.
- Public IPFS gateways (ipfs.io, dweb.link) return 429 for circuit artifacts; self-host them. SHA-256 pins are in the SDK's `DEFAULT_CIRCUIT_MANIFEST`.
- Chrome does not deliver a Web Worker's CSP violations to the page, so a report-only CSP shows nothing for mix-fetch. Test in enforce mode. (E-003)
- mix-tunnel restores client keys from IndexedDB unencrypted by default; reusing them lets a gateway link sessions. Use `storagePassphrase` or a fresh identity. (E-003 console)
- A static Next.js 16.5.3 export contains 7 inline scripts. (D-003)
- pnpm 12 fails `install` with `ERR_PNPM_IGNORED_BUILDS` when a dependency has an undeclared install script. Declare each in `allowBuilds:` in `pnpm-workspace.yaml` (`pnpm approve-builds '!pkg'`). Ours: `blake-hash` (circomlibjs's optional native hash) and `esbuild` (tsup's), both `false`; the SDK builds and Poseidon matches its reference without them.
- TypeScript 6 defaults `types` to `[]`: list `vite/client` / `node` explicitly in each tsconfig or ambient globals vanish.
- Vite 8 loads `vite.config.ts` natively and warns on extensionless relative imports: write `./src/csp.ts` (needs `allowImportingTsExtensions` in the node tsconfig).
- Playwright 1.66.1 needs Chromium build 1260 (`playwright install chromium`); browsers live in the shared `~/Library/Caches/ms-playwright`, one build per Playwright release.
- Vercel: builds from the repo root with pnpm taken from `packageManager` (12.30.1 confirmed in the build log); Node 26.x is its default. Pushes to `main` deploy production through the Git integration (`VERCEL_GIT_COMMIT_SHA` set); CLI deploys have no git metadata. `vercel link` writes a short-lived OIDC token to `.env.local` and appends `.vercel`/`.env*` to `.gitignore` (the `.env*` line would cancel `!.env.example`; removed). Vercel adds HSTS itself.
- The SDK's `HTTPClient` calls the global `fetch` directly, so it cannot go over Nym. Pass our own `IHTTPClient` (get, post, getBinary) to `.withHttpClient()` and to `RelayerInteractor`. (vendored `HTTPClient.ts`)
- If `blob:` workers are blocked, snarkjs never settles: the proof hangs with no error. Give every proof a timeout. (E-006 control)
- `RelayerInteractor` refuses an empty relayer list. The BSC relayer EOA is 0x9e2f1B234953F46c6091636290E9035618EA3C07 and its processor is the PrivacyPoolRelay above. (production `/v1/details`, 2026-12-20)
- mix-tunnel: "After this, the WASM is unusable until page reload" applies to `disconnectMixTunnel()`. Ending the worker that holds it and starting another works. (E-007)
- An abort signal stops our wait, not the request: mix-fetch runs it to completion inside the tunnel. A timed-out relay may have landed. (mix-fetch README)
- Two Nym clients on one slow line starve each other. Test gateways one or two at a time, and check the line's upload before blaming Nym. (D-015)
- The client looks up host names through the exit, at public resolvers (9.9.9.9, then 1.1.1.1 seen in the debug log). They see the exit's IP and the host name.
- The client stores its keys in IndexedDB as `wasm-client-storage-<clientId>`. (E-007)
- nym-gateway.nodes.guru timed out twice on 2026-12-20; not pinned.
- Playwright's request interception turns off the browser cache, so the 5.5 MB client downloads on every open.
- In Vitest's jsdom environment `import.meta.url` is not a `file:` URL; resolve test fixtures from `process.cwd()`.
- The SDK's own toolchain is TypeScript 5.9.2 + tsup 8.5.1 (upstream lockfile); the app uses TypeScript 6.0.3. pnpm keeps both: the vendored packages compile with theirs.
- Vercel restores `node_modules` from its build cache, so `pnpm install` finds nothing to do and skips `postinstall`, which is what builds the SDK. CI installs from scratch and does not show this. `vercel.json` therefore builds the SDK in its build command. (failed deploy of d93694f, 2026-12-20)
- Many automated page loads from one address make Vercel answer it with a 403 "Security Checkpoint" page (`x-vercel-mitigated: challenge`), which looks like the app failing. Others are unaffected. Run suites against production once, one worker, with the browser cache kept. (2026-12-24)
- A push is not a deploy. Check that the commit in the page footer is the new one before testing production.
- The Nym client always sends `Accept-Encoding: identity`, so the 1 MB pool snapshot cannot arrive compressed (351 KB with gzip). Through Nym it took 52 s on the lighter tunnel. (mix-fetch README; measured 2026-12-20)
- The pool tree's leaves are not note commitments: 1,042 leaves and 628 notes on 2026-12-20, with no value in common. Do not call them notes or deposits.
- `parseEventSnapshotTolerant` appears in the SDK's type file but is not exported at run time. Read snapshots through `HttpASPDataProvider.getEventSnapshot()`.
- The same is true of `sealValue`, `openSealed` and `POOL_VAULT_DEPOSITED_EVENT_ABI`: typed, but `undefined` at run time. TypeScript will not notice, so cover every new SDK import with a test that calls it. Use `EncryptedStorageService` for sealing. (2026-12-20)
- `executeDeposit` only adds the note in memory; it is saved when `flush()` runs. Cutout uses `prepareDeposit` alone and does its own saving, sending and waiting (D-018).
- IndexedDB databases whose name contains `cutout-` are deleted each time the tunnel opens. Keep the wallet out of them.
- Leaves and labels are compared as text, and the SDK pads them to 32 bytes. Use `toHex(x, { size: 32 })`; without it a leading zero is dropped and the note is never found. (2026-12-20)
- PoolVault keeps its last 16 roots on both BNB Chain and Sepolia. Read all of them with `roots(i)` rather than asking about one. (D-022)
- The Ragequit event after a partial withdrawal carries the same commitment that the withdrawal created, so it links the two in public. (E-016 receipts)
- Sepolia's gas for a plain payment is not 21,000: it was 204,600 to a never-used address and 21,000 to a used one; BNB Chain estimated 21,000 for both. Read code with `getCode`, never infer it from gas. (E-018, 2026-12-20)
- The approval service publishes every encrypted note as one list: `GET {asp}/{chainId}/public/note-events?entrypoint=…`, about 2 MB on Sepolia (3,090 notes) and 0.4 MB on BNB Chain (566), 2026-12-20. A deposit's note and a withdrawal's change are encrypted to the wallet's own viewing key. A note's label must be 32 bytes or decoding fails.
- That list takes `since` and `until`, both inclusive; with `until` set, `lastSyncedBlock` comes back as `until`. It also takes `limit`, and then answers `hasMore: true` when it held events back; the SDK's `getNoteEvents` drops `hasMore`, so read it from the raw answer. Without `limit`, both chains answered `hasMore: false` on 2026-12-21. One 2 MB answer through the lighter tunnel timed out; parts of about 200 notes did not. (E-019)
- The Sepolia relayer charged 0.1% of the amount plus gas. The BNB Chain relayer publishes the same for BNB: `feeBPS` 10 and `fixedFeeAmount` 21000 (`/v1/details`, 2026-12-21).
- **Dollars in the BNB Chain pool go in as ppUSDT.** USDT itself is switched off for deposits. ppUSDT is the pool's own wrapper: an ERC-4626 share over Aave's aBnbUSDT, so it earns Aave's yield while it is in the pool. The relayer's `/v1/details` lists its router (0x9929Ad2Edc2E0B5D59C3f5b2910812D0c8b84E16) and zap (0xc0FBB5D5936a6f089C1B30Ff0Fd0BEAd27b9F766), and the SDK reaches them through `session.yield`. In 0xbow's history up to block 141,218,931: deposits of BNB 125 from 92 addresses, ppUSDT 106 from 53, FDUSD 11 from 4, USDT 2 from 1, U 1 from 1; withdrawals and payments in BNB 178, ppUSDT 133, FDUSD 8, USDT 1, U 1. The relayer quoted a payment inside the pool at 0.0228 ppUSDT. Sepolia has no such router (its `yield` list is empty), so this can be tried only with real money, 10 ppUSDT or more. Cutout does not use it. (2026-12-24)
- The relayer's processor address is `contracts.relay` from `/v1/details`, not its `processors` list: the SDK maps it so (`evm-sdk/src/utils/RelayerDetails.ts:27`), and on Sepolia that address is the one in the E-016 withdrawal's logs. (2026-12-21)
- **`ragequit` belongs to the note's owner, not to whoever deposited:** `require(msg.sender == _proof.ownerAddress(), PoolVault_InvalidOwnerAddress())`. Somebody who was paid inside the pool can take the money out themselves, but must be registered and pay the gas. (PoolVault.sol at c06c4b9, 2026-12-24)
- **The relayer can register a new wallet on BNB Chain, not on Sepolia.** The BNB Chain Keystore (implementation 0x7b915008ffa267271e9e328430fe328ea02c5f04) has `setAuthPolicyWithSig`, and its `eip712Domain()` is "PrivacyPoolsKeystore", "1", 56; its relay contract has `registerAndRelay` (0xaaa7a340). The Sepolia Keystore (implementation 0x8d09ec4b814fd6ce41062d0ae5a68e5b9f11ad82) and relay contract have neither, so a new wallet there must register from its own address. A read-only call on the BNB Chain registry accepted our signature and refused a changed one with `Keystore_InvalidSignature`. (cast, 2026-12-24)
- Of the 104 relayed withdrawals in the BNB Chain snapshot of 2026-12-24, 12 used `registerAndRelay`, the latest in block 138,118,445 (0x7faddace47ab57bea3ab1b1c7be213a78aff6e00a7e6e574e266ed467c367698).
- A payment inside the pool is `POST /v1/quote/evm/{chainId}/transfer`, then `POST /v1/relay/evm/{chainId}/transfer`; a first withdrawal that registers goes to `…/register-and-withdrawal`. For a transfer the relayer calls PoolVault directly, so the proof's processor is `relayer.address`, not the relay contract. Quoted on 2026-12-24: 9,150,170,121,000 wei on Sepolia, 49,500,000,021,000 wei on BNB Chain.
- After a wallet registers, 0xbow's history lags the chain by a while, so the Keystore root it gives does not match yet. That is not an unregistered wallet.
- `EMPTY_BYTES32` is another SDK name that is typed but `undefined` at run time. Use viem's `zeroHash`.
- BNB Chain, 2026-12-21: about 0.45 s a block (1,000 blocks in 452 s; viem's table says 750 ms), base fee 0 and a tip of 0.05 gwei, so EIP-1559 transactions cost 0.05 gwei a gas. The free RPC accepts batched requests and a 9,000-block log range, which is only about an hour of chain time. The relayer's EOA (0x9e2f…3C07) is an EIP-7702 delegated account.

## Environment

| Var | Purpose | Where to get it |
|---|---|---|
| `WORK_DIR` | sepolia-gate spike working dir (throwaway key, notes, artifacts); outside the repo | local |
| `PP_SDK` | path to the monorepo `packages/` at c06c4b9, built | `git clone` 0xbow-io/privacy-pools-v2-monorepo, checkout `sdk-1.2.0` |
| `NYM_MIX_FETCH` | path to mix-fetch 3.1.2 `dist/index.js` for the Node spike | `spikes/nym-connectivity` after `npm install` |
