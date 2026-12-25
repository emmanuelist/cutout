# Cutout

**No server sees both your IP and your withdrawal.**

Cutout — a Privacy Pools wallet for BNB Chain that sends every wallet request over the Nym mixnet.

- Live app: https://cutout-zeta.vercel.app
- The 2:19 video: https://youtu.be/y1V9nI8j984 (one private payment, from the link to the money, recorded on the deployed app on Sepolia, a test network; then a 0.02 BNB deposit and its private withdrawal on BNB Chain mainnet; narration is a synthetic voice; captions included)
- Routing check (your IP and three wallet requests, with and without Nym): https://cutout-zeta.vercel.app/measure.html
- Proof for every claim: [docs/EVIDENCE.md](docs/EVIDENCE.md), raw captures in [docs/evidence/](docs/evidence/)
- Why it is built this way: [docs/DECISIONS.md](docs/DECISIONS.md)
- The site as plain text: https://cutout-zeta.vercel.app/llms.txt

Built for the BNB Privacy Hackathon (HackQuest), Nym and Privacy Pools tracks.

## The problem

A Privacy Pools withdrawal pays a new address without naming the deposit it came from. Your IP can
still tie the two together: the chain's RPC, the approval service and the relayer each see the address
of whoever asks. Cutout sends every one of those requests through the Nym mixnet, so they see a Nym
exit instead of you.

| Who | Your IP | Your withdrawal |
|---|---|---|
| This site (static files, no server code) | sees it | no |
| Nym's directory, validator.nymtech.net | sees it | no |
| Nym entry gateway (encrypted packets) | sees it | no |
| Nym mix nodes | no | no |
| Nym exit | no | only which service |
| BNB Chain RPC, 0xbow's approval service, 0xbow's relayer | no, they see a Nym exit | sees it |

No row has both.

### Why not a VPN, or Privacy Pools' own Tor setting?

A VPN hides your IP from the services, but the VPN company sees your IP and every service you reach, so
one company holds both. In a mixnet no single node sees both ends. Privacy Pools' own app has a "Connect
with Tor" setting, off by default, which its published descriptions say routes the app's RPC calls
([Bankless](https://www.bankless.com/read/crypto-privacy-expands-to-the-network-layer),
[anon-rpc adopters](https://ethereum.github.io/anon-rpc/adopters/)). Cutout routes the approval service
and the relayer too, from the first request, and the browser refuses any connection that skips the
tunnel.

## The judging lines, answered

Each heading is a requirement or judging line of the event, quoted as published.

### Nym — Network Privacy for Wallets, Apps and Agents

#### List each outbound flow as mixnet or clearnet and explain every clearnet exception.

Every wallet request goes through one function that sends it over Nym or not at all:
[`routedFetch.ts`](apps/web/src/net/routedFetch.ts). That covers BNB Chain's RPC, 0xbow's approval
service and 0xbow's relayer; the circuit files come from this site. The app's routing report lists each
request with its host, route, status and time, recorded by that function, and lists the direct
connections apart: this site, Nym's directory and the entry gateway, the three a mixnet client has to
reach directly. Evidence: E-008.

#### Compare the source IP seen by an echo service with and without the mixnet.

The [routing check](https://cutout-zeta.vercel.app/measure.html) asks the echo service api.ipify.org
for the address it saw, once directly and once through Nym, and says whether they differ. In the
recorded run they differed. Evidence: [E-022](docs/evidence/E-022-routing-check-light.json). It is the
only page allowed to connect directly, to four named hosts, and only when you press the button
(D-029).

#### Show the check that detects or prevents an accidental routing bypass.

- **Prevented by the browser:** an enforced Content-Security-Policy ([`csp.ts`](apps/web/src/csp.ts),
  served from [`vercel.json`](vercel.json)) lets the wallet connect only to this site, Nym's directory
  and four Nym entry gateways. No `unsafe-inline`, no `unsafe-eval`.
- **Prevented by the linter:** `fetch`, `XMLHttpRequest`, `WebSocket` and `EventSource` are forbidden in
  the app's code; only `src/net/` and the routing check may use them, each with its reason beside it.
- **Tested:** [`e2e/csp.spec.ts`](apps/web/e2e/csp.spec.ts) checks that the served policy is exact and
  that a direct request is refused, in CI on every push.
- **Detected live:** the routing report's "Try a direct request" sends one plain request to the BNB
  Chain RPC and shows the browser's refusal, or the bypass if it got through
  ([`bypassCheck.ts`](apps/web/src/net/bypassCheck.ts)).

If the tunnel drops, Cutout sends nothing and says so; it never falls back to a direct connection.

#### Compare latency for at least three real flows with and without the mixnet.

Three requests the wallet makes on BNB Chain, timed three times each way, the middle time shown.
Recorded on 2026-12-21 without constant cover traffic, the default ([E-022](docs/evidence/E-022-routing-check-light.json)):

| Request | Directly | Through Nym | Added |
|---|---|---|---|
| BNB Chain's latest block | 442 ms | 858 ms | +416 ms |
| 0xbow's approved-list root | 361 ms | 900 ms | +539 ms |
| The relayer's fees and limits | 295 ms | 2.84 s | +2.54 s |

A second run the same day, the one shown in the video ([E-025](docs/evidence/E-025-routing-check-video-run.png)):

| Request | Directly | Through Nym | Added |
|---|---|---|---|
| BNB Chain's latest block | 727 ms | 633 ms | −93 ms |
| 0xbow's approved-list root | 505 ms | 846 ms | +340 ms |
| The relayer's fees and limits | 250 ms | 1.30 s | +1.05 s |

The cost varies with the route the mixnet picks: across these two runs Nym added between nothing and
about 2.5 s per request.

#### End-to-end functionality on BNB Chain (25%)

On BNB Chain mainnet, from the deployed app, through Nym: a 0.02 BNB
[deposit](https://bscscan.com/tx/0xd2e2ac26108ffc647300ad97c64c6c92c05ea2fe48e5aea627ca08fe5b1a3f6d), approved by 0xbow within 27 minutes, then a private
[withdrawal](https://bscscan.com/tx/0x5cffc8e5a524fb59c479e7c53f83e01ff773ec36d77840ba85d82a9bf25cadb6) of 0.01989875 BNB to a new
address, sent by 0xbow's relayer. The depositor's address appears nowhere in the withdrawal (E-023,
E-024). Before either, the wallet rebuilt the pool's two trees and accepted them only after PoolVault and
Keystore confirmed the roots onchain (E-010). Paying another person inside the pool, taking a deposit
back, sending and restore from the recovery phrase are proven on Ethereum's Sepolia test network, with the
same code (E-015 to E-021, E-028, E-029).

On BNB Chain the wallet also takes USDT (D-037). That whole flow, a deposit, a private payment, a
withdrawal and the rest taken back, has been rehearsed with the app's own wallet code against the real
contracts on a private copy of BNB Chain, not yet with real money
([USDT](docs/evidence/E-031-rehearsal-usdt.json), [BNB](docs/evidence/E-031-rehearsal-bnb.json), E-031).
`pnpm rehearse` runs it again.

#### Use of the BNB stack (20%)

BNB Chain is the default network: Privacy Pools v2's production deployment on chain 56, read through
BNB Chain's RPC, and 0xbow's BNB Chain relayer ([`networks.ts`](apps/web/src/wallet/networks.ts)). USDT
goes into the pool through its own router, as shares of a vault that lends it on Aave. Each address was
checked onchain against the deployment's own records ([docs/CONTEXT.md](docs/CONTEXT.md)).

### Privacy Pools — Private Payments, Swaps, and Yield

#### Use the Privacy Pools v2 TypeScript SDK for at least one core operation: deposit, transfer, withdrawal, swap, or yield.

Deposit, transfer (paying another person inside the pool), relayed withdrawal and ragequit (taking a
deposit back to the address that made it, which needs no approval), with SDK 1.2.0, vendored unmodified
from `0xbow-io/privacy-pools-v2-monorepo` at `c06c4b9` (CI checks the source tree hash).

- A pool session is built with the SDK's own hooks for HTTP, RPC and approval data, so every one of its
  requests goes over Nym ([`networkDeposits.ts`](apps/web/src/wallet/networkDeposits.ts)).
- A deposit in USDT is the SDK's yield deposit: the money earns interest on Aave while it is in the pool.
  A private withdrawal turns it back into USDT on the way out, and is undone if less would arrive than the
  app showed.
- Before a withdrawal is sent, the relayer's quote is checked with the SDK's fee and payout checks
  ([`networkWithdrawals.ts`](apps/web/src/wallet/networkWithdrawals.ts)).
- Paying another person takes a link. The payee makes it, the payer opens it and pays from an approved
  deposit, and 0xbow's relayer sends it ([`paymentLink.ts`](apps/web/src/wallet/paymentLink.ts)). The payee
  finds the money on their own device with the SDK's payment-request scan
  ([`linkSecrets.ts`](apps/web/src/wallet/linkSecrets.ts)), in the pool's newest logs, which are read the
  same way for everybody (D-034).
- Restore finds a wallet's deposits with the SDK's note discovery
  ([`recovery.ts`](apps/web/src/wallet/recovery.ts)); the wallet's secrets are kept with its encrypted
  storage ([`keys.ts`](apps/web/src/wallet/keys.ts)).

#### Demonstrate the private flow on BNB Chain mainnet or testnet.

On BNB Chain mainnet, from the deployed app, over Nym: a 0.02 BNB deposit (block 140,689,053), approved
by 0xbow, then a withdrawal of 0.01989875 BNB through 0xbow's relayer to a new address (block
140,693,735). The relayer, not the wallet, sent it, and the depositor's address appears nowhere in its
receipt or call data:
[the withdrawal on BNB Chain](https://bscscan.com/tx/0x5cffc8e5a524fb59c479e7c53f83e01ff773ec36d77840ba85d82a9bf25cadb6),
[the deposit](https://bscscan.com/tx/0xd2e2ac26108ffc647300ad97c64c6c92c05ea2fe48e5aea627ca08fe5b1a3f6d)
(E-023, E-024, raw receipts in [docs/evidence/](docs/evidence/)). The same flow, with the rest taken back,
also runs on Ethereum's Sepolia test network
([the withdrawal on Sepolia](https://sepolia.etherscan.io/tx/0xfa765385386298cc3880b1d961ae7d483c2d09cf70d028bdb2912928a48f9741), E-016).

One wallet has also paid another inside the pool, on Sepolia, over Nym: 0.0003 test ETH through a payment
link, in [this transaction](https://sepolia.etherscan.io/tx/0x4e40721535fa67a6671c774dfff4b79436b224250b7f895c0979a59d148f203f) (block 12,402,613). It names neither wallet, and does not show the
amount. The payee found it with their own keys and [withdrew part of it](https://sepolia.etherscan.io/tx/0x47bfd6e5ee9364e912430f5c52c3d87960f531f3f7df8f27ac3f5fd24a9850ee) to a new address
(E-028). The same was then done again on the deployed site ([payment](https://sepolia.etherscan.io/tx/0x5d25733a4b962cc8efdc84f7ec7c5516ef519566a58db13baee3437fb2a176e0), E-029). No payment
between two people has been made with real money on BNB Chain yet.

#### Explain what stays private, what could still leak, and how the design reduces exposure.

Private: which deposit a withdrawal came from, on the chain, and your IP, from every service the wallet
talks to. When you pay another person through a link, the chain also shows neither the amount nor who was
paid, only that a payment happened and what the relayer took. What could still leak is [listed below](#what-could-still-leak).

#### Make the private flow easy to complete.

The wallet lays out the whole flow as seven steps, Tunnel, Wallet, Fund, Deposit, Approval, Withdraw,
Received, and works out which one you are at from where your money is, so the next action is the one in
front of you (D-026). Paying someone takes one link, opened or pasted. Withdrawing needs no browser wallet: the app's own keys stay on your device,
encrypted with your password (D-018).

## What could still leak

- **The deposit is public.** It comes from your wallet's address, and whoever funded that address is
  linked to it on the chain.
- **Amounts and timing.** An unusual amount withdrawn soon after a deposit can be matched by anyone
  watching the chain. Cutout does not hide the amount of a deposit or a withdrawal, or when it happens. Our own BNB Chain run is an example: 0.02 BNB
  in, all of it out 35 minutes later, easy to pair.
- **Whoever has a payment link can see whether it was paid,** and when, but not by whom or how much.
  Send it only to the person who should pay you.
- **Whoever you pay may recognise your deposit.** A payment inside the pool carries the approval of
  the deposit it came from, so the person paid may be able to tell which one that was. Taking money
  out in public, on either side, can tie the payment to the deposit for everyone.
- **The coin you use.** The chain shows the coin of every deposit, payment and withdrawal. So USDT hides
  only among the pool's other USDT, and BNB only among its BNB.
- **Being paid into a new wallet.** Only a wallet the pool knows can withdraw or pay. On BNB Chain, 0xbow's
  relayer registers a new one for a small fee, in a transaction of its own that shows the wallet's address.
  The address you withdraw to is not in it, but if one follows the other at once, they can be matched, so
  leave some time in between. On Sepolia the wallet has to register itself, which costs a little test ETH.
- **USDT in the pool is lent out.** The pool holds it as shares of 0xbow's vault, which lends it on Aave.
  It earns a little interest, and it is only as safe as those contracts. What a share is worth comes from
  BNB Chain's RPC, so a dishonest server could make a payment larger than you meant.
- **The first hops see your IP.** This site, Nym's directory and the entry gateway see it, but none of
  them sees a wallet request.
- **Your connection's rhythm, by default.** Without constant cover traffic, which is off unless you turn it on, someone watching your own internet line can tell when you send a request, though not what or where. Turning it on needs about 98 KB/s of upload.
- **How long you stay.** When the tunnel is quiet, Cutout sends a small read through it about every 40 seconds, because a Nym exit forgets a client that is silent for a minute. The exit and the BNB Chain RPC can tell from it how long a session lasts. It is the same public question every time, with nothing from your wallet in it.
- **You trust the code this site serves.** The page's own code decides where requests go, so a changed build could send them directly. The footer names the commit each page was built from, but your browser cannot check that the code matches it.
- **The proving files come from this site.** Every visitor downloads them when the page loads. That is about 56 MB. If one did not finish, Cutout stops before a withdrawal or a payment instead of fetching it then, which would tell this site when you make one.
- **The Nym exit sees which services you reach,** and the name lookups go through it; it does not see
  your IP.
- **The tunnel can fail.** In live runs some exits stopped answering. Cutout tests each new exit before it
  calls the tunnel open. If one goes silent later, or your device sleeps, it sends nothing more and says so;
  you open the tunnel again.
- **The network layer only.** Cutout uses Privacy Pools' circuits as published and does not change the
  proof system.
- **Not audited.** One real deposit and withdrawal on BNB Chain, of 0.02 BNB. The rest is proven with test
  money on Sepolia, and USDT only on a private copy of BNB Chain.

## Contracts

Cutout deploys no contracts. It uses 0xbow's Privacy Pools v2 deployments:

| BNB Chain (56) | Address |
|---|---|
| Entrypoint | `0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3` |
| PoolVault | `0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed` |
| Keystore | `0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71` |
| ASPRegistry | `0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0` |
| PrivacyPoolRelay | `0x01a8Fa4dbb60187aD8d3c3d08E7Fb8C14198A461` |
| ppUSDT, the vault shares the pool holds for USDT | `0x6C17bE9c864254CA4b2d36223f31AdE94B4d64c2` |
| Router, USDT into and out of the pool | `0x9929Ad2Edc2E0B5D59C3f5b2910812D0c8b84E16` |
| Zap, ppUSDT back into USDT after a deposit is taken back | `0xc0FBB5D5936a6f089C1B30Ff0Fd0BEAd27b9F766` |

| Sepolia (11155111) | Address |
|---|---|
| Entrypoint | `0x3191ED61Bc961667f368600caf147F08CffA2559` |
| PoolVault | `0x4DECEef285a24CA05999870887C895042731D7cB` |
| Keystore | `0x5b8883a2F8339560d8ebFeaabf93Ce4e7056c4cA` |
| Relay contract (the linked withdrawal was sent to it) | `0x87a5BFbAd7cA6B1FF3d9E631877B5930f17C24B0` |

## Run it

Needs Node 26.15.1 and pnpm 12.30.1 (`corepack enable`).

```bash
git clone https://github.com/emmanuelist/cutout.git
cd cutout
pnpm install        # also builds the vendored Privacy Pools SDK
pnpm dev            # http://localhost:5173
```

The gate, as CI runs it:

```bash
pnpm lint --max-warnings=0
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e       # Playwright, the policy enforced; installs: pnpm --filter @cutout/web exec playwright install chromium
```

The live tests use the real Nym network and run only on request, for example
`NYM_LIVE=light pnpm test:e2e` (see [`apps/web/e2e/`](apps/web/e2e/)).

`pnpm rehearse` runs a private payment from start to finish on a private copy of BNB Chain, once in USDT
and once in BNB, in about four minutes. It needs `anvil` from [Foundry](https://getfoundry.sh). It uses
new wallets and spends nothing; it asks BNB Chain's RPC and 0xbow's services directly, not over Nym
([`apps/web/fork/`](apps/web/fork/)).

## Layout

```text
apps/web        the app: Vite + React, static, no backend
vendor/pp-sdk   Privacy Pools v2 core-sdk and evm-sdk at c06c4b9 (MIT), unmodified
spikes/         the feasibility tests that came before the app
docs/           STATE, PLAN, DECISIONS, EVIDENCE, CONTEXT, DESIGN
```

## License

GPL-3.0-or-later ([LICENSE](LICENSE)). Cutout ships snarkjs (GPL-3.0) and serves the Privacy Pools
circuit files (GPL-3.0-or-later); the vendored SDK is MIT and keeps its own notice.
