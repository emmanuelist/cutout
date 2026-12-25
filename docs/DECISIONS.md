# Decisions

Append-only. To change a decision, add a new entry that supersedes it.

## D-001 · Build Cutout: a Privacy Pools v2 client for BNB Chain with every request over Nym · 2026-12-20 · accepted

**Context:** The BNB Privacy Hackathon offers a Nym track (network-flow coverage, routing report, end-to-end on BNB Chain) and a Privacy Pools track (usefulness, v2 features). Privacy Pools hides the onchain link between deposit and withdrawal, but the RPC, ASP and relayer still see the user's IP on every request. A Privacy Pools user reported (Telegram, 2026-12-13) that opening the site over Tor often crashes their Tor client.
**Decision:** Build Cutout, a Privacy Pools v2 client for BNB Chain (chain 56) that routes every network request through the Nym mixnet with `@nymproject/mix-fetch`, enforced by a strict CSP, failing closed, with a live routing report. Claim: "No server sees both your IP and your withdrawal."
**Alternatives:** Zama confidential payments on BSC testnet with Nym routing (kept as fallback); a NEAR Intents confidential-intents app via OutLayer (testable on mainnet only, and its docs state that solvers see plaintext intents).
**Consequences:** Depends on 0xbow's live BSC deployment, ASP and relayer, and on Nym's network. Revisit if the BSC pool is paused, or the proof system changes with no SDK release, by 2027-01-05 (BN254 warning, 2026-12-06).
**Evidence:** E-001, E-002, E-003.

## D-002 · Sprint foundation profile · 2026-12-20 · accepted

**Context:** One builder.
**Decision:** Work items as a checklist in docs/PLAN.md; small commits to `main` that pass the gate; no GitHub labels or milestones.
**Alternatives:** Full profile (issues, branches, PRs), which adds overhead with no second builder to coordinate.
**Consequences:** Switch to full if a second builder joins.

## D-003 · Vite 8 + React 19 static single-page app, not the Next.js starter · 2026-12-20 · accepted

**Context:** The claim rests on a strict CSP with no `unsafe-inline`. A static export of Next.js 16.5.3 (built 2026-12-20 to check) contains 7 inline scripts, which would need per-build hashes in the policy.
**Decision:** A Vite static SPA with no backend. `script-src 'self' 'wasm-unsafe-eval'`. The thesis, context line and lede are written into the static `index.html`, so AI screens and link previews read them without JavaScript.
**Alternatives:** Next.js with build-time script hashes (fragile, changes every build); Next.js with nonces (needs a server, and a server would see the user's IP).
**Consequences:** No server rendering; the starter's CI, audit and link-preview pieces are adopted by hand.

## D-004 · License: GPL-3.0-or-later · 2026-12-20 · accepted (builder's decision)

**Context:** The Privacy Pools SDK (MIT) depends on snarkjs (GPL-3.0), and Cutout self-hosts the circuit artifacts (GPL-3.0-or-later per the monorepo LICENSE).
**Decision:** Cutout is GPL-3.0-or-later. The vendored SDK keeps its MIT notice.
**Alternatives:** MIT for our code, which is incompatible in practice once bundled with GPL components.

## D-005 · Vendor the Privacy Pools SDK at sdk-1.2.0 c06c4b9 · 2026-12-20 · accepted

**Context:** SDK 1.2.0 is not published to npm (`@privacy-pools-v2/evm-sdk` returns 404). The code checked in E-002 is branch `sdk-1.2.0`, commit c06c4b9 (2026-12-10).
**Decision:** Vendor `core-sdk` and `evm-sdk` source at that commit into `vendor/pp-sdk`, unmodified; any patch gets its own DECISIONS entry.
**Consequences:** Upgrades are manual; watch the monorepo for circuit or contract changes (BN254).

## D-006 · Seed the state and keystore trees from the ASP snapshot, verified onchain · 2026-12-20 · accepted

**Context:** A withdrawal rebuilds the state tree from logs since deployment. The free Sepolia RPC has pruned them; free RPCs cap getLogs at 50–1400 blocks; the free BSC RPC serves only ~10,000 recent blocks without an archive token.
**Decision:** Seed `stateLeafCacheSeed` and `keystoreLeafCacheSeed` from the ASP event snapshot, accepted only if the latest roots pass `isKnownRoot` on PoolVault and Keystore. Cache the snapshot locally; refresh when older than ~1 h.
**Alternatives:** A paid archive RPC (needs an account, and its provider would see the scan pattern); scanning in small chunks (~1,000 calls over the mixnet).
**Consequences:** A wrong snapshot can only produce an invalid proof, not a theft: the contracts check the root. The ASP learns nothing new: the snapshot is the same public file for every user.
**Evidence:** E-002 (Sepolia), CONTEXT.md (BSC check).

## D-007 · Hold the BSC mainnet deposit · 2026-12-20 · accepted (builder's decision)

**Context:** Approval time on BSC can only be measured with our own deposit (~0.02 BNB float, recoverable by withdrawal or ragequit, minus cents). Risks while parked: BN254, upgradeable contracts, key loss.
**Decision:** No mainnet deposit until the builder says go. Before it: ragequit tested on Sepolia, keys backed up, the money parked for the shortest time possible.

## D-008 · Private repo during the build, public before submission · 2026-12-20 · accepted (builder's decision)

**Context:** The submission requires a codebase link judges can open. A public repo during the build is visible to other entrants.
**Decision:** github.com/emmanuelist/cutout is private now and is made public before the HackQuest form is submitted, at M5 at the latest.
**Alternatives:** Public from the first commit (open history from day one, but visible to other entrants for the whole build).
**Consequences:** Every commit is still written as public (AGENTS.md protocol). The switch to public is a tracked item in PLAN.md; preflight checks it from a logged-out browser.

## D-009 · Vendored SDK manifests: drop unused workspace deps, pin upstream's lockfile versions · 2026-12-20 · accepted

**Context:** D-005 vendors the SDK unmodified. Its `package.json` files depend on `@privacy-pools-v2/circuits` and `@privacy-pools-v2/contracts` (`workspace:*`), which fail to build outside the monorepo, and use version ranges and pnpm catalogs that resolve differently here.
**Decision:** Change only the two `package.json` files: drop those two dependencies (nothing in `src/` or the built output imports them), pin every dependency to the version upstream's `pnpm-lock.yaml` resolved at c06c4b9 (toolchain included: tsup 8.5.1, TypeScript 5.9.2), keep only the `build` script. `src/` and the build config stay byte-for-byte upstream; CI checks the git tree hashes.
**Alternatives:** Vendor the prebuilt `dist/` (smaller, but not reviewable or reproducible); build with our TypeScript 6.0.3 (a toolchain upstream never tested).
**Consequences:** `pnpm install` builds the SDK. Upstream's tests are not vendored; the SDK is exercised by our own tests (Poseidon reference vector now; the flow tests with the app).
**Evidence:** `vendor/pp-sdk/README.md`; `apps/web/src/sdk.test.ts`.

## D-010 · The Content-Security-Policy, as served today · 2026-12-20 · accepted

**Context:** AGENTS.md fixes `default-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src blob:` and a pinned `connect-src`. With `default-src 'none'` the page also needs its own stylesheet, images and fonts, and a policy should close the directives `default-src` does not cover.
**Decision:** One policy in `apps/web/src/csp.ts`: `style-src`, `img-src`, `font-src`, `manifest-src` and `connect-src` set to `'self'`; `base-uri`, `form-action` and `frame-ancestors` set to `'none'`. `'wasm-unsafe-eval'`, `worker-src blob:` and the Nym hosts are added together with the tunnel, not before, each covered by `e2e/csp.spec.ts`.
**Consequences:** No inline styles or scripts anywhere; React style props still work (set through the CSSOM). The e2e suite asserts the served header equals this string, so the hosting config cannot drift from it.
**Evidence:** E-004.

## D-011 · Design direction: the handoff, as moving light · 2026-12-20 · accepted (builder's decision)

**Context:** Three concepts were rendered at 375 and 1440 px on data from the E-002 run: [A, overprint](design/a-overprint.png), two inks around an empty cut-out; [B, handoff](design/b-handoff.png), a chain of hops at night; [C, zero](design/c-zero.png), a computed count. Reviewed as stills, A scored highest and B lowest. Stills could not show motion, which B is built on.
**Decision:** B, rebuilt as a moving scene: light stops at three glass lenses and starts again past the exit ([desktop](design/chosen-desktop.png), [phone](design/chosen-phone.png), [tunnel down](design/chosen-tunnel-down.png)). The rebuild draws the services as separate branches and adds the page host and the Nym directory, both missing from B's first version. The withdrawal screen takes C's progress steps. Rules and tokens: `docs/DESIGN.md`.
**Alternatives:** A, which proves the claim best in a still but is flat; C, whose number states the claim more than it shows it.
**Consequences:** The scene is a canvas, so it needs an HTML text equivalent, a pause control and a reduced-motion frame. Open: lines cross labels on phones, and frame rate on a real phone is unmeasured.

## D-012 · The context line says "every wallet request" · 2026-12-20 · accepted (builder's decision)

**Context:** The line said Cutout sends "every request" over the mixnet. Opening the tunnel makes direct requests to the Nym directory (10 in the E-002 run), and the page itself loads directly.
**Decision:** "Cutout — a Privacy Pools wallet for BNB Chain that sends every wallet request over the Nym mixnet." Wallet requests are the RPC, approval service and relayer calls. The direct ones stay listed in the routing report. The thesis is unchanged.
**Consequences:** C-2 now carries this wording. Same-origin circuit files are not wallet requests: they are preloaded and identical for every visitor.

## D-013 · How the SDK is bundled for the browser · 2026-12-20 · accepted

**Context:** Bundled as is, the vendored SDK crashed the page on load: circomlibjs's entry point pulls in an EdDSA module that needs Node's `Buffer`. The app and the SDK also resolved two copies of viem 2.45.3, and zod's probe for `new Function` raised a policy violation on every load.
**Decision:** The SDK source stays unmodified. `apps/web/vite.sdk.ts` points `circomlibjs` at its own Poseidon module, the only part the SDK uses. `pnpm-workspace.yaml` drops the optional, types-only peers that split viem. The app imports the SDK only through `src/sdk.ts`, which turns on zod's `jitless` mode first; lint enforces it. Circuit files come from our origin through `src/circuits.ts`, checked against the SDK's pinned SHA-256.
**Alternatives:** A `Buffer` polyfill: more code in the bundle to keep code we never call. Patching the SDK: breaks the byte-for-byte check against upstream.
**Consequences:** The SDK adds about 1.3 MB gzipped, so it loads after the first screen, not with it. The app's own policy gains the two sources when the app first runs the SDK (D-010).
**Evidence:** E-006.

## D-014 · How the app runs the Nym tunnel · 2026-12-20 · accepted

**Context:** mix-fetch cannot reopen a tunnel once it is closed, until the page reloads. The client is a 5.5 MB download (18 MB decoded). A reused client identity lets a gateway link visits.
**Decision:** The client runs inside our own worker (`src/net/tunnel.worker.ts`). Closing or losing the tunnel ends that worker; opening starts a new one with a new identity, and the old keys are deleted. The tunnel opens only when the user asks. Four gateways from four operators are pinned in the policy and tried in random order. `src/net/routedFetch.ts` is the only way out, and it records host, method, status and time, never paths or bodies. This adds `'self'` to `worker-src`, and the sources D-010 reserved for the tunnel.
**Alternatives:** Reload the page to reconnect: loses the user's place. Any gateway: would open `connect-src` to every host.
**Consequences:** If all four gateways go offline, the app needs a new build. All but one node in Nym's directory that we could use as an entry can also act as an exit, and the exit is chosen by the Nym client, so one operator could by chance hold both ends. That operator would see an IP and a destination host, not the withdrawal, which stays inside TLS.
**Evidence:** E-007.

## D-015 · Full decoy traffic by default, a lighter tunnel by choice · 2026-12-20 · accepted

**Context:** The Nym client sends decoy packets at a constant rate, about 98 KB/s up. On a line with about 95 KB/s of upload the tunnel opened but every request timed out. With the constant rate off, the same line answered in about a second.
**Decision:** Full decoy traffic stays the default. A "Lighter tunnel" option turns the constant rate off, says what it gives up, and is never switched on by the app.
**Consequences:** In the lighter mode, someone watching the user's own connection could tell when a request is sent. What each server sees is the same in both modes, so the thesis holds in both.
**Evidence:** E-007.

## D-016 · Pool history is accepted only on roots we compute · 2026-12-20 · accepted

**Context:** The free BNB Chain RPC serves about 10,000 blocks of logs, so the pool's trees come from the approval service's snapshot. The first rule accepted a snapshot when the root in its last row was known onchain. That checks the claimed root, not the leaves beside it.
**Decision:** The app rebuilds both trees from the leaves and asks PoolVault and Keystore whether they know the roots it computed, in one multicall that also returns the block number. A snapshot more than 8,000 blocks behind the chain (about an hour) is refused. The last good snapshot is kept in the browser and checked onchain again on each visit.
**Alternatives:** Ship a snapshot with the site: smaller download, but stale within the hour. Trust the claimed root: a changed leaf would go unnoticed until a proof failed.
**Consequences:** The first visit downloads about 1 MB through Nym. A known root can be an older one, so the block the service says it covers is still its claim: new entries it left out would be missed, though it cannot alter existing ones. The snapshot's lists of deposits, transfers and exits are not covered by this check.
**Evidence:** E-010.

## D-017 · The scene is the lenses, and it shows only what we know · 2026-12-20 · accepted (builder's decision)

**Context:** D-011 chose moving light. Three versions were built in the app on live requests and compared ([desktop](design/scene-versions-desktop.png), [phone](design/scene-versions-phone.png)): the lenses, the product's split mark at full size, and an eye that never sees both sides.
**Decision:** The lenses. The app knows when a request leaves and when its answer arrives, not where it is in between, so a waiting packet drifts among the mix layers and reaches its service only when an answer comes back. A failed or unsent request never reaches it. With the tunnel closed, the scene replays the Sepolia withdrawal from E-002 at 4x speed and says so.
**Alternatives:** The mark and the eye: both removed from the code. Showing a packet move hop by hop: the app cannot see the hops, so it would be invented.
**Consequences:** On a slow request the packets wait in the middle for several seconds, which is what is happening.
**Evidence:** E-011.

## D-018 · Cutout has its own wallet, not a browser extension · 2026-12-20 · accepted

**Context:** A deposit has to be signed and broadcast by some account. A browser wallet broadcasts through its own RPC, outside Nym, so that RPC sees the user's IP and deposit address. Chrome on Android has no extension wallets at all. Withdrawals were already planned to need no connected wallet.
**Decision:** Cutout makes its own account from a 12-word recovery phrase. The user sends funds to its address, and Cutout registers the pool keys and deposits from there, every request over Nym. The phrase is stored only sealed under a password (the SDK's scrypt and XChaCha20-Poly1305 store). Pool keys come from the same signed message as Privacy Pools' own sample app, so the phrase alone can derive them again. Each transaction is saved, sealed, before it is sent. If no answer comes back, the app sends the same signed bytes again, which can be mined only once, and signs nothing new until that one is settled.
**Alternatives:** Connect a browser wallet: familiar, but the deposit would leave from the user's IP and the phone would be left out.
**Consequences:** Users must keep a recovery phrase and make one transfer to fund the address. That transfer is public and is made outside Cutout. Deposits run on Sepolia for now, and the app says so. The proving files are downloaded by every visitor on page load, so asking for them reveals nothing.
**Evidence:** E-013.

## D-019 · Approval is looked up on the device, in the whole list · 2026-12-20 · accepted

**Context:** The approval service can answer for a single deposit, but that question tells it which deposit the asker owns. Its list holds approved deposits only, so it cannot say that one was turned down.
**Decision:** The app downloads the whole approved list over Nym, computes its root, and uses the list only if that root equals the registry's `latestASPRoot`. The deposit is then looked up on the device. A missing deposit reads "Not approved yet", never "rejected"; an unfinished or unconfirmed check reads as not checked. While a deposit waits, the app looks every minute, and downloads the list again only if the onchain root has moved.
**Alternatives:** Ask for one deposit's status: a few bytes, but it names the deposit.
**Consequences:** About 0.7 MB per new list on Sepolia (about 0.13 MB on BNB Chain). The service still sees that someone downloads the list, at what time. An approval shown as approved is not checked again until the page is reloaded.
**Evidence:** E-014.

## D-020 · Taking a deposit back uses a key list the registry confirms · 2026-12-20 · accepted

**Context:** The contract's ragequit pays a whole deposit back to the address that made it, with no approval. Its proof shows that the owner's key is in the Keystore's tree, so it needs every registered key. Public RPCs no longer serve the old events, and the approval service publishes the keys only inside the pool's full history.
**Decision:** The app takes the key list from that history, builds the witness itself with the SDK's own service, and goes on only if Keystore says it knows the root. Only the key tree has to pass, so a fault elsewhere in the history cannot block an exit. The history is kept on the device and checked again before each use. The transaction is saved before it is sent, like a deposit (D-018), and counts as a return only when the pool's Ragequit event names that deposit.
**Alternatives:** The SDK session's own ragequit: it reads the keys from logs the RPC no longer has. Asking the Nym client for compressed answers: it always asks for uncompressed ones.
**Consequences:** About 5 MB over Nym the first time on Sepolia, about 1 MB on BNB Chain. The exit skips approval but still needs the approval service's server, or a saved copy that is recent enough. It is public, and the app says so before it asks. The wallet keeps back enough for this fee when it works out the largest deposit. Every visitor downloads the ragequit proving files too, 9 MB, after the wallet's code and one file at a time.
**Evidence:** E-015.

## D-021 · The scene's motion changes as you watch · 2026-12-20 · accepted (builder's request)

**Context:** In D-017 every waiting packet drifted the same way and the glass never moved, so the scene looked like one short loop.
**Decision:** Packets launched one after another take different routes, and a waiting packet changes how it drifts every 3.5 s. The light on the three lenses moves in three ways, 5.5 s each: a glint that runs round, rings that open, and pairs that turn opposite ways. Each state has its own motion: while opening, your light reaches out to the directory and the gateway; an answer lands as a ring; a failed request breaks apart where it stopped; with the tunnel down the glass is dark and still. D-017's rule stands: a waiting packet stays among the mix layers, and only an answered one reaches its service. The routes and drifts are drawings, not readings. A brighter ray wanders inside the amber beam, always from the entry gateway, the only way in; on a wide screen the gateway in use is named there. The light on the glass is white, so it cannot be read as an IP (amber) or a withdrawal (teal).
**Alternatives:** Making the lenses themselves move: the whole background would be redrawn every frame, which phones would pay for.
**Consequences:** Pause and reduced motion still hold everything still. Headless Chromium on a laptop draws 60 frames/s; on a phone this version is not measured yet.
**Evidence:** `apps/web/src/scene/flights.test.ts`, `apps/web/e2e/tunnel.spec.ts`.

## D-022 · A withdrawal never asks a server about itself · 2026-12-20 · accepted

**Context:** The relayer has to see the recipient, the amount and the proof. The RPC does not, but asking it about one note, one root or one transaction hash would tell it which withdrawal is the user's.
**Decision:** The app reads whole lists and looks things up on the device: all 16 recent pool roots, the current key root, the approved root, and the pool's public logs in bulk. It finds its own withdrawal in those logs. The user first sees the amount, the address and the highest fee, and confirms; the app then takes a 60-second quote and stops if the fee is above that. The record, with the key to what stays in the pool, is saved sealed before the single request to the relayer. That request is never repeated: if no answer comes, the app watches the pool's log until the attempt can no longer land, 300 s by the chain's clock.
**Alternatives:** Asking for the transaction's receipt: quicker, but it names the withdrawal. Sending again after a lost answer: the pool would accept only one, but the user could not tell which.
**Consequences:** The first fee takes minutes on Sepolia, because the pool's history is about 5 MB. A lost answer means a wait of about six minutes. Taking back the rest of a deposit after a partial withdrawal publicly links the deposit's address to that withdrawal; the app warns first and suggests withdrawing the rest privately.
**Evidence:** E-016.

## D-023 · The wallet pays from its own address, and guards the private side · 2026-12-20 · accepted

**Context:** Money left at the deposit address, change from fees or a balance not deposited, needs a way out, and leftover BNB from the demo must go back to the builder. That address is public and tied to every deposit it made.
**Decision:** A payment is worked out first, then signed only for the gas and fee the user saw; if the network now asks more than twice that, nothing is signed. It is saved before it is sent, and a lost answer sends the same bytes again (D-018). The amount and recipient shown afterwards come from the chain's copy of the transaction. Paying an address that a private withdrawal went to is warned about, because it shows both are the same person's; a private withdrawal to an address the wallet has already paid is refused for the same reason. Whether the recipient runs code is read from the chain.
**Alternatives:** Guessing code from gas: wrong on Sepolia, where a plain payment to a new address used 204,600 gas. Blocking the risky payment outright: a user may have reasons, so it is a warning with a different button.
**Consequences:** For the demo, the private withdrawal goes to an unused address, and leftovers go back to the address that funded the wallet. "Send everything" leaves behind whatever part of the agreed fee was not used.
**Evidence:** E-018.

## D-024 · Finding money from the recovery phrase, on the device · 2026-12-21 · accepted

**Context:** A wallet restored from its 12 words on another device knows its keys but none of its notes. Asking a server for "notes of this key" or "notes after block N" would tell it which notes are the user's, or when the wallet was used.
**Decision:** The app downloads the pool's history (D-020, checked onchain), plans block ranges of about 200 notes each from it, from block zero to the history's last block, and downloads every range of the published note list. Every wallet asks for the same ranges. It tries its viewing key on every note on the device, rebuilds each commitment it opens and keeps it only if the history holds it; a note whose nullifier the history has spent, or that was taken back, is counted as spent. A found note's block, transaction and time come from the history. A failed range is asked once more, as a public read; a second failure stops the search, which then shows nothing rather than a partial answer. A range the service cut short is split. Large public downloads go through the tunnel one at a time, each timed from its turn.
**Alternatives:** One request for the whole list: 2 MB, and it timed out inside the Nym client. Asking from a start block: smaller, but it hints at when the wallet was used. The SDK session's own discovery: it reads logs the free RPCs no longer serve.
**Consequences:** About 2 MB of notes on Sepolia (0.4 MB on BNB Chain) plus the history, minutes through the mixnet. Anything newer than the history shows up on the next search. When the tunnel opens but carries nothing, the search fails and the app says to reopen it; with a dead tunnel the history download waits out its full 15 minutes first.
**Evidence:** E-019.

## D-025 · One wallet, two networks: BNB Chain, and Sepolia to try it free · 2026-12-21 · accepted (builder's request)

**Context:** The wallet ran on Sepolia only. The product is for BNB Chain, and the demo uses real BNB; judges and first-time visitors should still be able to try every step for free.
**Decision:** Each network is one description: chain, Privacy Pools deployment, relayer, RPC, approval service, log window and download sizes. Every part of the wallet takes it. BNB Chain uses 0xbow's production deployment and relayer; the relayer's processor is `contracts.relay` from its `/v1/details`, as the SDK maps it, and was checked onchain. The wallet opens on BNB Chain; the choice is sealed with the wallet and locked while anything is being sent. Each network keeps its own records. The text names the chosen chain and coin, and on BNB Chain it says that whoever funds the address is linked to it in public.
**Alternatives:** Two separate apps: twice the code to keep true. Opening on Sepolia: safer for a careless visitor, but the product is a BNB Chain wallet and nothing moves until the user funds the address.
**Consequences:** The same address and keys serve both networks, so a deposit on Sepolia and one on BNB Chain come from the same public address. The RPC code stays out of the first screen's bundle. Until a real deposit is made, deposits and withdrawals on BNB Chain are unproven; the footer says so.
**Evidence:** E-020.

## D-026 · The wallet is one route of seven stops, one step raised at a time · 2026-12-21 · accepted (builder's choice)

**Context:** Below the lens scene the wallet was stacked panels on bare ground: tunnel facts, deposit, receipts, search, sending and the phrase all at once. A first-timer could not tell where they were between a public deposit and a private withdrawal, and at 1440 px the content sat in a narrow column.
**Decision:** Of three phone sketches (one step at a time; two sides of the glass; the scene pinned beside the steps), the builder chose one step at a time. A line of seven stops, Tunnel, Wallet, Fund, Deposit, Approval, Withdraw, Received, sits under the scene. The current step is one raised slab and everything finished or secondary folds into a ledger beside it at 1440 px and below it on a phone. The step comes from where the money is: in the pool and approved, in the pool, out, or not in yet. It is never chosen from the order. The tunnel stop shows the tunnel's real state, so a dropped tunnel shows up on the route. White marks stops already passed, tide the two private stops, and doused a tunnel that is down (D-011). On a phone the seven names give way to "Step n of 7".
**Alternatives:** Two sides of the glass: the strongest picture of the claim, but a weak guide through the steps. Scene pinned beside the steps: ties each step to the services it uses, but halves the scene on a laptop.
**Consequences:** The wallet logic, every message and every test selector stay as they were; only the arrangement changed. The tunnel's own control stays in the first screen, and a step that needs it offers "Go to the tunnel". A deposit taken back marks Approval and Withdraw as skipped, not done. Buttons in the ledger are always the quiet kind, so the step's action is the only primary one. Once money is in the pool, the wallet's tools fold behind "More with this wallet". A down tunnel stop reads "Tunnel down", never colour alone. A design review returned "fix" twice. It confirmed seven of its eight findings from captures; the eighth, hiding Withdraw while a take-back is confirmed, is in the code but waits for an approved deposit to be captured.
**Evidence:** a live Sepolia run on a local build on 2026-12-21 moved the route through Deposit, Approval and Received. The deposit was in block 12,380,900, approval came back "not approved yet", and the take-back was in block 12,380,931; the full amount returned less the network fee, and the only direct host was validator.nymtech.net. The run's last check failed on one console error from a Nym exit that stopped answering. An earlier run lost its tunnel before the balance read, and the route showed the tunnel stop as down.

## D-027 · The tunnel tests itself when it goes quiet · 2026-12-21 · accepted (builder's request)

**Context:** Two live withdrawal runs on 2026-12-21 lost the tunnel during the pool's 5 MB history download. The tunnel stayed "open", nothing came back, and the app waited out the download's 15-minute limit; afterwards even 1 KB reads timed out. The Nym client's own silence check (`exit_silent`) did not fire, and it cannot be tuned. A download sends nothing back until it is whole, so a slow download and a dead tunnel look the same from outside.
**Decision:** When a request is waiting and nothing has come back for 60 s, the tunnel sends one small read through itself: BNB Chain's latest block number, the read it already makes when it opens. An answer within 90 s means the tunnel is alive and the wait goes on; no answer closes the tunnel as `exit_silent`, failing the waiting requests as "may have gone through". Nothing is repeated automatically. The read goes through the routed fetch, so it appears in the routing report; no new host, so the CSP is unchanged.
**Alternatives:** A shorter download limit: it would also kill healthy slow downloads on a light tunnel. Retrying automatically: a request may already have reached the server (D-022).
**Consequences:** A dead tunnel is reported in about 2½ minutes instead of 15 (E-021: closed after 224 s). A download that stalls while the tunnel still answers small reads is not caught, and still waits out its own limit (E-021's second attempt).
**Evidence:** E-021; `src/net/tunnel.test.ts` ("a tunnel that goes silent").

## D-028 · No real-phone walk-through before the demo · 2026-12-21 · accepted (builder's decision)

**Context:** M3's first item was done only when a first-timer got through the journey unaided on a real phone. The demo is filmed on a laptop.
**Decision:** The builder's words: "since it's laptop and with the demo … I don't want to test the real phone". M3's journey item closes without the phone walk-through. Every UI change is still screenshotted at 375 px and 1440 px, and the 375 px layout is checked for sideways scroll in the browser tests.
**Alternatives:** Keeping the phone walk-through as the exit check: it would catch touch and real-network problems that screenshots cannot, but it takes the builder's time ahead of the demo.
**Consequences:** On a real phone, the journey, the pool read, a deposit, a withdrawal and proofs stay unverified. The only phone evidence remains the tunnel opening on an Android phone (E-009) and the lens scene's frame rate (E-017). Judges who open the link on a phone see layouts checked only in a desktop browser at phone width.
**Evidence:** none; this is a scope decision.

## D-029 · A separate routing-check page may connect directly, to four hosts, on request · 2026-12-21 · accepted (builder's choice)

**Context:** The Nym track's required routing report asks to "Compare the source IP seen by an echo service with and without the mixnet", to "Compare latency for at least three real flows with and without the mixnet" and to "Show the check that detects or prevents an accidental routing bypass". The wallet cannot compare anything "without the mixnet": its policy refuses every direct connection, which is the point (D-010).
**Decision:** Of three options (a separate measure page; a CLI script run by the builder; a with/without toggle in the wallet), the builder chose a separate page, `/measure.html`. It is the only exception to "one network path". It has its own policy: the wallet's, with exactly four more `connect-src` origins: the echo service api.ipify.org, the BNB Chain RPC, 0xbow's approval service and 0xbow's relayer. It connects to them directly only when the visitor presses "Measure directly", then sends the same requests through Nym. It shows whether the echo service saw a different address, with the addresses hidden until asked, and the middle of three times for each request both ways. Nothing is saved. The wallet's policy and code are unchanged. The wallet's routing report gains "Try a direct request": one plain request to the BNB Chain RPC, counted as refused only when the browser itself reports a `connect-src` violation, and shown as a bypass if it is answered. It also links to the check.
**Alternatives:** A CLI script: no exception in the app, but a judge cannot run it from the link. A toggle in the wallet: one place to look, but it would put a direct path inside the wallet's own policy.
**Consequences:** The served policy differs by path. `vercel.json` gives `/measure.html` its own policy and every other path the wallet's; `src/csp.test.ts` checks both, and that the extra origins are exactly the hosts the page measures. The direct side sends the visitor's IP to four hosts, which the page says before the button. Through Nym, a silent exit fails the run; the page says why and offers to reopen (once in four live runs on 2026-12-21).
**Evidence:** E-022; `e2e/csp.spec.ts` (the routing check's policy; the bypass check refused in the wallet), `e2e/measure.spec.ts` (`NYM_LIVE`), `src/measure/flows.test.ts`, `src/net/bypassCheck.test.ts`.

## D-030 · The landing page is the app's own page, with the proof as static text after it · 2026-12-21 · accepted (builder's request)

**Context:** Entries may be screened by an AI that reads the live link's HTML without running JavaScript, the README and the repo. The page served only the thesis without JavaScript, had no navigation, no link-preview image, no icon and no README. The comparison with the category's best products found the product was not visible as a product beyond the first screen.
**Decision:** One page stays both pitch and app. A header with How it works, Proof, Routing check and Source sits above the thesis. After the app, three static HTML sections follow: "Who sees what" (each party and whether it sees your IP or your withdrawal; "No row has both."), "The judging lines, answered" (each Nym and Privacy Pools requirement and judging line quoted as published, with the answer and links to check it) and "What could still leak". The footer moved out of React into the static page, with the build commit written in at build time. A link-preview image (`og.png`, the real first screen with the controls hidden), icons and `/llms.txt` were added, and a README repeats the same answers. Every sentence has a claims-table row (C-3 to C-7). The page says plainly that no money has moved on BNB Chain yet.
**Alternatives:** A separate landing page in front of the app: one more click before the product, and two pages to keep true. Answers in the README only: an AI screen that reads only the live link would miss them.
**Consequences:** The page is longer; the first screen is unchanged. Links to GitHub 404 until the repository is public (D-008). When the first BNB Chain deposit and withdrawal are made, the BNB Chain answers, the limits, the footer, the README and `llms.txt` must all change together.
**Evidence:** `e2e/csp.spec.ts` ("without JavaScript the page still states the claim…"); screenshots at 375 and 1440 px.

## D-031 · Constant cover traffic becomes opt-in; the routing report reads without luck · 2026-12-21 · accepted (builder approved the benchmark fixes)

**Supersedes:** D-015 (full decoy traffic by default).
**Context:** Four cold judges read the deployed site (internal benchmark, 2026-12-21). Two who opened the default full tunnel saw it fail: one waited about 2½ minutes and got "Pool not read.", the other 3½ minutes and "tunnel down". All three who tried the lighter tunnel had it open in 11–28 s. Two also found the routing report hard to read without JavaScript or a working tunnel: the outbound flows existed only in the live app, links pointed at `#report`, which only JavaScript creates, and the routing check showed dashes until a run succeeded, with failures drawn in the success colour.
**Decision:** The tunnel opens without constant cover traffic by default, on the wallet and the routing check alike. One shared control, "Constant cover traffic, for fast connections", turns it on, and its trade-off is always shown beside it. The landing page lists every outbound host with its route and reason as static text. Its links no longer point at elements only JavaScript creates. The routing check shows the dated E-022 run as static text below the live check. Failed timings use the error colour.
**Consequences:** By default, someone watching the user's own internet line could tell when a request is sent, but not what or where. That was already the case in the lighter mode, and what each server sees is unchanged, so the thesis holds. The no-JavaScript browser test now also checks the flow table, every in-page link and the recorded run.

## D-032 · A withdrawal uses only proving files the page already downloaded · 2026-12-21 · accepted (benchmark fix the builder approved)

**Context:** Every visitor downloads the proving files when the page loads, so asking for them reveals nothing (D-018). A file that failed then was fetched again when needed. For a withdrawal that is the moment of proving, so this site's host would see the user's IP shortly before the withdrawal reached the chain. Cold judges raised it, and the code confirmed it.
**Decision:** The withdrawal proof takes its files only from the page-load download (`heldFile`), waiting for it if it is still running. If a file is still missing after that, the withdrawal stops before proving with "The proving files did not finish downloading", sends nothing and asks for a reload. Deposits and ragequit still fetch on demand: both are made from the depositor's own public address, so their timing links nothing new.
**Consequences:** A user on a line where the download failed must reload and wait before withdrawing. The limits section says so.

## D-033 · The tunnel keeps itself open with a small read, and is called open only after an answer · 2026-12-24 · accepted (builder asked for the fix)

**Changes:** D-027 (the tunnel tested itself only while a request was waiting).
**Context:** A tunnel left alone for 150 s failed its next request every time on the deployed site. The cause, found before any code changed: a Nym exit forgets a client that sends it nothing for 60 s and never says so, and the Nym client has no keep-alive of its own (docs/CONTEXT.md). The wallet page died the same way a little later, once its last pooled connection closed. Separately, an exit can accept a client and pass nothing on, and the client calls that open.
**Decision:** Three changes, all using the read the tunnel already made on opening, BNB Chain's latest block number.
1. After 40 s with nothing coming back, the tunnel sends that read, and again every 15 s until something does. If nothing comes back within 30 s (90 s while a request is waiting), it closes as before.
2. A new tunnel is "open" only after the read is answered. A silent exit is replaced through the same gateway, so no further operator sees the IP; after three in a row it stops and says so.
3. The timing comes from the tunnel's worker, because browsers slow a hidden page's timers. If the worker's own clock stood still for more than 60 s, the device slept, the exit has forgotten us, and the tunnel closes at once.

No request made by the user is ever repeated: a deposit or relay may already have gone through (D-022).
**What the keep-alive reveals:** The exit and the BNB Chain RPC can tell how long a session lasts. In the lighter mode, someone watching the user's line may see its rhythm. It carries nothing from the wallet, is the same public question every time, and uses a host already contacted, so the policy is unchanged. The limits sections on the site and in the README say this. The routing report counts these reads on their own line and lists each one on request.
**Alternatives:** Reopening the tunnel whenever a request follows a long silence: no extra traffic, but every return costs 10 to 20 s, a new exit, and possibly a new gateway that sees the IP. A random interval: it would hide little, because the session's length still shows. Repeating the failed request: unsafe for anything that moves money.
**Consequences:** Opening takes a few seconds longer, because it includes the first answer. An idle tab sends about 90 small reads an hour. Closing the tunnel stops them.
**Evidence:** E-026; `src/net/tunnel.test.ts`, `src/net/probe.test.ts`.

## D-034 · Paying another person: a link the payee makes, paid from inside the pool · 2026-12-24 · accepted (builder approved building it, on Sepolia, on a branch)

**Context:** The Privacy Pools track asks to "Build private payments, swaps, or yield into an application on BNB Chain". Cutout had deposits, withdrawals and sending from its own public address, so its only private payment was a withdrawal, which shows the amount and the recipient's address.
**Decision:** The payee makes a payment link; the payer opens or pastes it and pays from an approved deposit with the SDK's 1-in, 2-out transfer through 0xbow's relayer; the payee finds the money on their own device.
1. **The link carries everything after `#pay=`,** which browsers never send to a server. It holds a one-time note address, the amount, the network and an expiry of 7 days, and names nobody. A checksum refuses a damaged link, because money paid to one would be lost.
2. **Each link is one note slot, meant to be paid once.** The payer's wallet refuses a link it has paid, a link whose note is already in the pool, and a link it made itself.
3. **A link's secrets come from the 12 words** and a random unused number for that day (at most 64 a day), so a restored wallet can still find the money.
4. **Finding a payment asks nothing about it.** The app reads the pool's logs for the newest 9,000 blocks, the same range for everybody, and counts a payment only if the pool recorded that exact note in the same transaction. For an older link it says so and downloads the whole record only when asked.
5. **A payee whose wallet the pool has not seen** is registered by the relayer in their first withdrawal on BNB Chain. Sepolia's contracts cannot do that, so there the wallet registers itself, for a little test ETH. An unregistered wallet is now reported as such, where it used to look like a missing note.
**What stays private, and what does not:** The chain shows that a payment happened and what the relayer took, not the amount, the payer or the payee. Known limits, to be stated wherever the feature is claimed:
- Anyone who has the link can see whether and when it was paid, not by whom or how much.
- The payee's note carries the label of the payer's deposit, so the payee may be able to tell which deposit paid them.
- On BNB Chain a new payee's first withdrawal shows their Cutout wallet's own address beside the address they withdraw to. If that wallet is later funded in public, the two can be connected.
- Taking a received payment out with `ragequit` publishes the label, and so the payer's deposit. A payer who takes the rest of a deposit back in public ties their address to the payment, and the amount can be worked out from what is left.
- The short code on a link tells two links apart. It proves nothing about who made it.
**Alternatives:** A permanent address to be paid at: every payer would hold the same identifier and could compare notes. Withdrawing straight to the payee's address: simpler, already possible, but public in amount and recipient. The payer making a claimable link: the money could be claimed by whoever sees the link first.
**Consequences:** Every visitor downloads one more circuit at page load, about 22 MB, after the others, so that paying does not ask this site for a file (D-032). 9,000 blocks is about an hour on BNB Chain, so a payee who comes back later will often need the longer look. The route without coins of one's own can be proven only on BNB Chain, with real money.
**Evidence:** unit tests (`links`, `linkSecrets`, `paymentLink`, `withdrawals`, `Payments`), `e2e/sdk.spec.ts` (a real payment proof that only the link's maker can open), `e2e/payments.spec.ts`; the live run on Sepolia, E-028.

## D-035 · Payment links are merged and live · 2026-12-24 · accepted (builder approved merging and pushing)

**Context:** D-034 was built on the branch `private-payments` and proven on Sepolia from a local build (E-028).
**Decision:** It is merged to `main`, so it is on the deployed site for everybody.
**What the first live run found:** The tunnel dropped while a new payee was registering, and the app then had no button to go on. Registering is now offered again, or can be put away; "Check again" goes on to the second key; and through a closed tunnel the app asks to open it first (d67a4d4).
**Consequences:** The limits listed in D-034 are on the site and in the README, and stay there. No payment has been made on BNB Chain yet.
**Evidence:** E-029.

## D-036 · A receipt is kept on the device once read, and an older transaction is rebuilt from public records · 2026-12-24 · accepted

**Context:** The free RPC servers keep receipts for about 10,000 blocks: 75 minutes on BNB Chain, 33 hours on Sepolia. The app asked for every receipt again on each visit. On BNB Chain an older deposit therefore showed "BNB Chain did not answer", and so did the balance. On Sepolia a transaction that went through, but was never confirmed on the device, was recorded as replaced.
**Decision:**
1. The first time a receipt is read, it is saved with the transaction's own record, sealed like the rest of the wallet.
2. Without a receipt, the block comes from the chain's copy of the transaction, which the servers do keep. What it did comes from this wallet's record if it was confirmed before. Otherwise it comes from 0xbow's public history of the pool (a deposit, a take-back), from the key registry (a registration), or from the payment itself when it went to a plain address, which cannot turn a payment down.
3. The network fee is then missing, and the app says so.
4. A payment to an address that runs code is called unknown, because nothing can tell any more whether it was accepted.
5. "Replaced" is said only when the chain does not have the transaction at all.
**Privacy:** The new question names the wallet's own public transaction, as the question for its receipt always did, through Nym. Nothing private is asked about (D-022).
**Rejected:** a paid archive server (another party that sees the requests, and its key would sit in a public page); the pool's logs for the old block (the same servers refuse logs that old).
**Evidence:** E-030.

## D-037 · USDT beside BNB, held in the pool as shares of the pool's own vault · 2026-12-24 · accepted (builder approved building it on a branch; merging and real money are not decided)

**Context:** Cutout took only BNB, and an amount one person owes another is easier to agree on in dollars. The pool on BNB Chain takes no USDT itself: deposits of it are switched off. It takes ppUSDT, shares in 0xbow's vault, which lends the USDT on Aave. Of the 245 deposits in 0xbow's public history on 2026-12-24, 106 were ppUSDT and 125 were BNB.
**Decision:**
1. **BNB Chain has two coins in the app, BNB and USDT.** Sepolia keeps one, because its deployment has no such vault. New payment links on BNB Chain start on USDT; an opened link chooses its own coin; the user can change either.
2. **People read USDT, the pool counts shares.** What somebody types or asks for is shown exactly. A figure worked out from the rate is rounded to four decimals. The number of shares, what one is worth and when that was read are under Proof. No interest rate is shown, because it changes.
3. **A deposit is one exact allowance and one call to the pool's router.** The app works out the shares itself and keeps back 1 part in 100,000 of the amount. The SDK's own sizing reads the price twice and gives up when a second passes in between, which over the mixnet it nearly always does (docs/CONTEXT.md).
4. **A link carries its coin.** Links made before this open as before, in the network's own coin. A payer needs money in that coin, and the app says so.
5. **A withdrawal turns the shares back into USDT on the way out,** through the same router, with a least amount: if less would arrive than the app showed, the whole transaction is undone.
6. **A deposit taken back comes out as shares,** because the pool returns what it holds. One more step turns them into USDT, up to two transactions. The app offers it until it is done, also on a device that knows only the 12 words.
7. **On BNB Chain, registering a new payee is a step of its own, for every coin.** 0xbow's relayer sends it and takes its fee from the money received. This replaces point 5 and the third known limit of D-034: a first withdrawal no longer shows the wallet's own address beside the address it pays. The price is one more fee, and time between the two steps is still needed, because they can be matched by when they happen. The relayer also has no combined step for the router.
8. **The rate is read together with everything else the app reads,** through Nym, whichever coin is about to move, so that the question does not say which.
**Known limits,** to be stated wherever the feature is claimed:
- USDT in the pool is lent on Aave. It is only as safe as 0xbow's vault and Aave, besides the pool. The app says so where the coin is chosen.
- What a share is worth comes from the RPC. A dishonest one could make a payment larger than the payer meant. A withdrawal is protected by point 5.
- The chain shows the coin of every payment and withdrawal, because the relayer's fee is paid out in it (`asset` in the pool's `Transacted` event). So USDT hides only among the pool's other USDT, and BNB among its BNB: 106 deposits and 133 private spends in USDT up to 2026-12-24, beside 125 and 178 in BNB.
- A deposit is as public in USDT as in BNB.
- Network fees of a deposit and a take-back are paid in BNB. Being paid and withdrawing privately need none.
**Alternatives:** FDUSD and U, which the pool holds as they are: 11 deposits and 1 in the whole history, so little to hide among. The SDK's own yield session from start to finish: it fails as in point 3, and it would send and save transactions itself (D-018). Registering inside the first withdrawal, as before, for BNB only: two different flows, and the one with less privacy.
**Consequences:** The pool's least deposit is 10 ppUSDT, which the app rounds up to 10.07 USDT today. In the rehearsal a private payment cost 2.3 cents, and registering and withdrawing cost the payee 3.3 cents each. The full flow in USDT can be proven on the real chain only with real money.
**Evidence:** E-031; unit tests (`coins`, `rates`, `money`, `deposits`, `withdrawals`, `links`, `recovery`, `networkDeposits`, `networkWithdrawals`, `Payments`, `WalletPanel`); `pnpm rehearse`.

## D-038 · Money that another device has spent is found out on this device, and never offered again · 2026-12-24 · accepted

**Context:** The same 12 words can be open on two devices, and each keeps its own records. When one had spent a deposit, the other still showed it as "in the pool". It made a proof, the relayer refused it (`PoolVault_NullifierAlreadySpent`), and the app said "Your money is still in the pool. Try again in a minute", which was false, and trying again could never work. Found in a live test on Sepolia with an old copy of a test wallet.
**Decision:**
1. **The pool's history decides, not this device's records.** Before a price is asked for, the app looks for the note's own nullifier, and for a take-back of it, in the history it has to download anyway. Only this wallet's keys give that number, so nobody else's entry can match, and nobody is asked about it (D-022).
2. **After an attempt that failed, the copy of the history on this device is too old to trust.** The next try uses one made after the attempt.
3. **The search with the 12 words also remembers which of this wallet's notes are gone.** Such a deposit is shown as spent and is not counted, and what was left of it appears on its own.
4. The words for a refusal no longer say where the money is, because the app does not know it at that moment.
**Rejected:** showing the relayer's own error text. It is another party's claim about our money, and the pool's record answers the same question.
**Consequences:** One more download of the history after a refusal: about 1 MB on BNB Chain, 5 MB on Sepolia. A second device still shows old figures until a withdrawal, a payment or a search is tried there.
**Evidence:** unit tests (`withdraw`, `withdrawals`, `recovery`, `networkHistory`, `WalletPanel`, `Payments`); E-033.

## D-039 · The screen stays on while the wallet is at work · 2026-12-24 · accepted

**Context:** The app asks people to keep the page open for work that can take minutes, but a phone switches its own screen off after a minute or so, and a page behind a dark screen stops, tunnel included. A live test showed what that does: a laptop went to sleep 12 s after a withdrawal had reached Sepolia. The money arrived, and the page never said so (E-032).
**Decision:** While something the user asked for is running (a deposit, a payment, a withdrawal, a take-back, a search), and while the tunnel opens, the page asks the browser to keep the screen on. It lets go as soon as that ends, and asks again when the page comes back into view.
**Rejected:** Keeping the screen on for as long as the tunnel is open, or while waiting for 0xbow's approval: that takes up to half an hour, needs nobody to watch, and would empty a phone's battery.
**Known limits:** Somebody can still lock the phone or switch to another app. A browser can refuse, for example when the battery is low; then nothing else changes.
**Evidence:** `src/awake.test.tsx`, `WalletPanel.test.tsx`, `TunnelPanel.test.tsx`; in Chromium, under the app's own policy, the lock was held while the tunnel opened and released when it failed.

## D-040 · What 0xbow's service leaves out of the pool's history is read from the chain · 2026-12-24 · accepted

**Context:** 0xbow's service sends the pool's history as one file. At 21:00 UTC on 2026-12-24 the Sepolia pool passed 5,000 leaves, and from then on the file ended there, with `hasMore: true`, and no way to ask for the rest that we could find (the SDK has none, and `since`, `fromBlock`, `page`, `offset` and `cursor` changed nothing). Without the newest leaves nobody could prove anything about a new deposit or payment on Sepolia. A live payment check ran into it minutes later: the payee's withdrawal was refused five times with "The pool's history was not confirmed." and nothing was sent. The live site had the same fault.
**Decision:**
1. When the service says there is more, the app reads the events of the pool and the key registry after the last block it did send, from the chain, and adds the same rows 0xbow would have published. The roots are still computed here and accepted only if the contracts know them (D-016).
2. On Sepolia those events come from `rpc.sepolia.ethpandaops.io`, through Nym like everything else. The other free servers keep only about the last 10,000 blocks, a day and a half, so a new visitor could not get them there.
3. The part the service sent is kept on the device and not downloaded again: after the first time, only the events since are read. The question always starts at the same block, the same for everybody, so it does not say when this device last looked.
**Rejected:** Asking only for what is new since this device's last visit: smaller, but the starting block would mark the device. Waiting for 0xbow to fix it: Sepolia is where anybody can try the wallet for free.
**Known limits:** The events grow with time, by roughly 0.15 MB a day at the present pace. The BNB Chain pool had 1,118 leaves that day; should it pass 5,000, the app does the same there, but only while the cut is less than about an hour old, because no free server we know keeps older BNB Chain events.
**Evidence:** `poolChanges.test.ts` (0xbow's own rows for 44 blocks, made again from the chain's events), `networkHistory.test.ts`, `takeBack.test.ts`; on both real chains, not over Nym, the rebuilt roots were the ones the contracts know; E-032.

## D-041 · The public texts follow the event's scored criteria, and open on one payment · 2026-12-25 · accepted (builder asked for everything human and AI judges read to be brought up to date)

**Context:** The README and the site answered the tracks' requirements, but quoted only some of the nine scored criteria. The payment between two people, which the new video is about, was one sentence inside a long answer. The routing report was only the app's own word for itself, and the line that says what Cutout is (C-2) still had no proof of its own on BNB Chain.
**Decision:**
1. **The README, the site and `llms.txt` quote every scored criterion of both tracks,** word for word and with its weight. The tracks' own requirements stand under the criterion they belong to. The README has the full answer, the site a shorter one, `llms.txt` a line or two.
2. **After the wallet, the site opens on one payment and its four marks,** drawn as the video draws them: solid amber for a mark left behind, a dashed teal outline for the same mark cut out.
3. **What can be checked without trusting us comes first:** `node docs/check.mjs` reads the live site's policy and the transactions from the chains and searches them again; a live test holds the routing report against Chromium's own network log (E-037).
4. **Links to exact lines are pinned to one commit,** so later edits do not move them. Links to documents follow `main`.
5. **The video's words are in `docs/VIDEO.md` as text,** taken from its captions.
6. **How long 0xbow's approval took is said once,** among the limits.
**Alternatives:** A separate page for judges: two places to keep true, and the live link is what they open. Text for machines only: every sentence here is on the page for everybody.
**Consequences:** The site is longer below the wallet; the first screen is unchanged. The test counts carry their date and have to be changed together with it, in three places.
**Evidence:** E-037, C-2, C-17 to C-26; `e2e/csp.spec.ts` ("without JavaScript the page still states the claim…") fails if a criterion, a requirement or the payment's table goes missing; screenshots at 320, 375, 768 and 1440 px.
