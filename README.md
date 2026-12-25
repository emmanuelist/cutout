# Cutout

**No server sees both your IP and your withdrawal.**

Cutout — a Privacy Pools wallet for BNB Chain that sends every wallet request over the Nym mixnet.

[![CI](https://github.com/emmanuelist/cutout/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/emmanuelist/cutout/actions/workflows/ci.yml)

One person can also pay another through a link. The chain then shows neither of them, nor the amount, and every server
that handles the payment sees a Nym exit instead of an IP.

[![Two screens at the same moment. The payer's says "You paid this link." The other person's says "0.001 test ETH was paid to you inside the pool."](docs/media/payment-arrives.png)](https://youtu.be/y1V9nI8j984)

**[Watch the 2:19 video](https://youtu.be/y1V9nI8j984)** ([what is said, as text](docs/VIDEO.md#what-is-said)): one private payment, from the
link to the money, recorded on the live site on Sepolia, a test network, between two wallets of ours. Then a deposit and
its private withdrawal with real money on BNB Chain. The voice is synthetic.

Built for the BNB Privacy Hackathon (HackQuest), Nym and Privacy Pools tracks.

## Check it yourself

| Open or run | What you will see | What you need |
|---|---|---|
| [The withdrawal on BNB Chain](https://bscscan.com/tx/0x5cffc8e5a524fb59c479e7c53f83e01ff773ec36d77840ba85d82a9bf25cadb6), or [its receipt as a file](docs/evidence/E-024-bsc-withdrawal-receipt.json) | Real money, sent to a new address by 0xbow's relayer. The address that made [the deposit](https://bscscan.com/tx/0xd2e2ac26108ffc647300ad97c64c6c92c05ea2fe48e5aea627ca08fe5b1a3f6d) is nowhere in it | Nothing |
| [The live app](https://cutout-zeta.vercel.app), then "Try a direct request" under Routing report | Your own browser refusing a request that skips Nym | No wallet, no coins, no tunnel |
| [The routing check](https://cutout-zeta.vercel.app/measure.html) | The IP an echo service sees, and the time of three wallet requests, directly and through Nym | A few minutes |
| `node docs/check.mjs` | [The script](docs/check.mjs) reads the live site's policy and both transactions from the chains, and searches them for the people in them | Node 20 or later, nothing to install |
| [docs/EVIDENCE.md](docs/EVIDENCE.md) | The proof behind every public sentence, with [raw captures](docs/evidence/) | Nothing |

Also: [why it is built this way](docs/DECISIONS.md), and [the site as plain text](https://cutout-zeta.vercel.app/llms.txt).

## The problem

Pay someone on BNB Chain and you leave four marks: who paid, who was paid, how much, and your IP, with every server your
wallet asks. After that, anyone who knows one of the two addresses can read everything else it does. A client can see
what a freelancer's other clients pay. A competitor can count a shop's sales. Someone paid from a company's address can
see what everybody else is paid.

Privacy Pools can keep the first three off the chain. The fourth was never on it. The chain's RPC, the approval service
and the relayer each see the address of whoever asks, so your IP can tie a private withdrawal back to the deposit it
came from. Cutout sends every one of those requests through the Nym mixnet, so they see a Nym exit instead of you.

| Who | Your IP | Your withdrawal |
|---|---|---|
| This site (static files, no server code) | sees it | no |
| Nym's directory, validator.nymtech.net | sees it | no |
| Nym entry gateway (encrypted packets) | sees it | no |
| Nym mix nodes | no | no |
| Nym exit | no | only which service |
| BNB Chain RPC, 0xbow's approval service, 0xbow's relayer | no, they see a Nym exit | sees it |

No row has both.

### What one payment left behind

![The payment as the chain recorded it: sent by 0xbow's relayer, to the pool, value 0. Searched for the payer, the one who was paid and the amount: 0 found each time](docs/media/payment-on-chain.png)

This is the payment in the video, read back from Sepolia. The payer, the person paid and the amount were each searched
for in the transaction and its receipt: 0 found, while the relayer's address, which has to be there, was. [The transaction](https://sepolia.etherscan.io/tx/0x78f2f62d009d08de386591e8a3160270a05725799d270b858876e8d0b6c417f8),
[its receipt](docs/evidence/E-035-sepolia-payment-receipt.json), [its call data](docs/evidence/E-035-sepolia-payment-tx.json).
The person paid then [withdrew part of it](https://sepolia.etherscan.io/tx/0x85d4be291b97dff38438b6751eb89087e23df666cc637474a503a2fb5056f32f) to an address that had never been used (E-035). No payment between two
people has been made with real money on BNB Chain yet.

### Why not a VPN, or Privacy Pools' own Tor setting?

A VPN hides your IP from the services, but the VPN company sees your IP and every service you reach, so
one company holds both. In a mixnet no single node sees both ends. Privacy Pools' own app has a "Connect
with Tor" setting, off by default, which its published descriptions say routes the app's RPC calls
([Bankless](https://www.bankless.com/read/crypto-privacy-expands-to-the-network-layer),
[anon-rpc adopters](https://ethereum.github.io/anon-rpc/adopters/)). Cutout routes the approval service
and the relayer too, from the first request, and the browser refuses any connection that skips the
tunnel.

## The judging lines, answered

Every scored criterion of both tracks is a heading here, word for word, with its weight. The quoted lines under them are
the tracks' own requirements. Links to exact lines are pinned to one commit.

### Nym — Network Privacy for Wallets, Apps and Agents

Nym's examples of what to build include "a shielded-pool client that protects network metadata". That is what Cutout is.

#### Network-flow coverage (30%) — Demonstrate mixnet coverage and explain clearnet exceptions.

> List each outbound flow as mixnet or clearnet and explain every clearnet exception.

Every wallet request goes through [one function](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/net/routedFetch.ts#L7-L52) that sends it over Nym
([mix-fetch](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/net/tunnel.worker.ts#L43-L48)) or does not send it at all. These are all the hosts the wallet page can reach:

| Host | Route | What for |
|---|---|---|
| `bsc-rpc.publicnode.com` | Nym mixnet | Balances, receipts, checking the pool's roots, sending a deposit |
| `api-v2.0xbow.io` | Nym mixnet | 0xbow's approval service: the pool's history, the approved list |
| `relayer-v2-prod-149184580131.us-east1.run.app` | Nym mixnet | 0xbow's relayer: a price, then the private payment or withdrawal |
| `ethereum-sepolia-rpc.publicnode.com`, `api-dev.0xbow.io`, the testing relayer | Nym mixnet | The same three, when Sepolia is chosen |
| `rpc.sepolia.ethpandaops.io` | Nym mixnet | The newer part of the pool's history, when Sepolia is chosen |
| this site | Direct | The page, its code and the proving files. **Exception:** it already knows your IP from serving the page |
| `validator.nymtech.net` | Direct | Nym's directory. **Exception:** a mixnet client has to find the mixnet before it can use it |
| one of four pinned entry gateways (`wss://`) | Direct | **Exception:** the first hop into the mixnet. It sees your IP and encrypted packets, not where they go |

The app's routing report lists every request as it happens, with its host, route, status and time. That is the app's own
word, so [a test](apps/web/e2e/report.spec.ts) holds it against the browser's. On the live site, on BNB Chain, all 15
wallet requests went over Nym. Chromium's own network log named the same three direct hosts as the report, and none of
the wallet's services. The log of a page that connects directly on purpose named every one of them, so a bypass would
have shown ([E-037](docs/evidence/E-037-routing-report-bnb-chain.json)). There is also
[the same report during the withdrawal with real money](docs/evidence/E-037-routing-report-real-withdrawal.png).

#### Routing report (25%) — Show source-IP comparisons, bypass detection or prevention, and latency measurements for at least three flows.

> Compare the source IP seen by an echo service with and without the mixnet.

The [routing check](https://cutout-zeta.vercel.app/measure.html) asks the echo service api.ipify.org for the address it saw, once directly and
once through Nym, and says whether they differ. In the recorded run they differed
([E-022](docs/evidence/E-022-routing-check-light.json)). It is the only page allowed to connect directly, to four named
hosts, and only when you press the button (D-029).

> Show the check that detects or prevents an accidental routing bypass.

- **Prevented by the browser:** an enforced Content-Security-Policy ([`csp.ts`](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/csp.ts#L14-L33), served from
  [`vercel.json`](vercel.json)) lets the wallet connect only to this site, Nym's directory and four Nym entry gateways.
  No `unsafe-inline`, no `unsafe-eval`.
- **Prevented by the linter:** `fetch`, `XMLHttpRequest`, `WebSocket` and `EventSource` are
  [forbidden in the app's code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/eslint.config.js#L7-L12); only `src/net/` and the routing check may use them, each
  with its reason beside it.
- **Tested:** [`e2e/csp.spec.ts`](apps/web/e2e/csp.spec.ts) checks that the served policy is exact and that a direct
  request is refused, in CI on every push.
- **Detected live:** the routing report's "Try a direct request" sends one plain request to the BNB Chain RPC and shows
  the browser's refusal, or the bypass if it got through ([`bypassCheck.ts`](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/net/bypassCheck.ts#L13-L39)).

If the tunnel drops, Cutout sends nothing and says so; it never falls back to a direct connection.

> Compare latency for at least three real flows with and without the mixnet.

Three requests the wallet makes on BNB Chain, timed three times each way, the middle time shown. Recorded on 2026-12-21
without constant cover traffic, the default ([E-022](docs/evidence/E-022-routing-check-light.json)):

| Request | Directly | Through Nym | Added |
|---|---|---|---|
| BNB Chain's latest block | 442 ms | 858 ms | +416 ms |
| 0xbow's approved-list root | 361 ms | 900 ms | +539 ms |
| The relayer's fees and limits | 295 ms | 2.84 s | +2.54 s |

The cost varies with the route the mixnet picks. In a second run the same day the same three came back between 0.09 s
sooner and 1.05 s later through Nym ([E-025](docs/evidence/E-025-routing-check-video-run.png)).

#### End-to-end functionality on BNB Chain (25%) — Demonstrate the wallet, app or agent working on BNB Chain.

With real money on BNB Chain mainnet, from the live app, through Nym, on 2026-12-21:

1. [The deposit](https://bscscan.com/tx/0xd2e2ac26108ffc647300ad97c64c6c92c05ea2fe48e5aea627ca08fe5b1a3f6d): 0.02 BNB into the pool, in block 140,689,053.
2. 0xbow approved it.
3. [The private withdrawal](https://bscscan.com/tx/0x5cffc8e5a524fb59c479e7c53f83e01ff773ec36d77840ba85d82a9bf25cadb6): 0.01989875 BNB to a new address, in block 140,693,735. 0xbow's relayer sent
   it, not the wallet, and the depositor's address is nowhere in its receipt or call data.

The raw receipts, as the chain gave them out: [deposit](docs/evidence/E-023-bsc-deposit-receipt.json),
[withdrawal](docs/evidence/E-024-bsc-withdrawal-receipt.json). You can repeat the part that costs nothing: a
new, empty wallet on BNB Chain rebuilds the pool's two trees, uses them only after PoolVault and Keystore confirm their
roots onchain ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/pool/trees.ts#L11-L29)), reads its balance and searches the whole pool. That took under two
minutes on the live site, tunnel included (E-037).

**Not on BNB Chain with real money yet:** paying another person, taking a deposit back, sending, and restoring from the
12 words. They are proven on Sepolia with the same code (E-015 to E-021, E-028, E-029, E-032, E-035). USDT has been
rehearsed against the real contracts on a private copy of BNB Chain
([USDT](docs/evidence/E-031-rehearsal-usdt.json), [BNB](docs/evidence/E-031-rehearsal-bnb.json), E-031).

**Why Sepolia:** Privacy Pools v2 runs on BNB Chain mainnet, not on BNB Chain's test network. Its docs call Sepolia
["the canonical development environment for Privacy Pools v2"](https://docs.privacypools.com/deployments/sepolia). So the
wallet has a switch: BNB Chain for real money, Sepolia to try everything for free.

#### Use of the BNB stack (20%) — Show how BNB Chain tools or standards support the project.

- **BNB Chain is the default network** (chain 56): Privacy Pools v2's production contracts, 0xbow's BNB Chain relayer and
  a public BNB Chain RPC, all reached only through Nym ([`networks.ts`](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networks.ts#L108-L148)). Each address was
  checked onchain against the deployment's own records ([docs/CONTEXT.md](docs/CONTEXT.md)).
- **BNB and USDT, its native coin and a [BEP-20](https://github.com/bnb-chain/BEPs/blob/master/BEPs/BEP20.md) token.**
  USDT goes into the pool through its own router, as shares of a vault that lends it on Aave's BNB Smart Chain market.
- **Transactions** are signed on your device as BNB Chain's dynamic-fee kind
  ([BEP-226](https://github.com/bnb-chain/BEPs/blob/master/BEPs/BEP226.md)).
- **BNB Chain's own public servers** answer [`docs/check.mjs`](docs/check.mjs), and BscScan shows the same transactions.
- **`pnpm rehearse`** copies BNB Chain at a recent block and runs the whole flow against its real contracts.

### Privacy Pools — Private Payments, Swaps, and Yield

> Use the Privacy Pools v2 TypeScript SDK for at least one core operation: deposit, transfer, withdrawal, swap, or yield. Demonstrate the private flow on BNB Chain mainnet or testnet.

Four of the five, with SDK 1.2.0: deposit, transfer, withdrawal and yield. The deposit and the private withdrawal ran on
BNB Chain mainnet with real money, a transfer between two people on Sepolia, and yield (USDT) on a private copy of BNB
Chain.

> A short write-up covering the user problem, the SDK features you used, and what stays private.

The problem is [above](#the-problem). The SDK features are in the table below, and what stays private is after it.

#### Real-world usefulness (30%) — Solve a clear user or business problem on BNB Chain.

Being paid on BNB Chain means handing over your history: whoever pays you can look up your address and read the rest.
Cutout is for people who have to be paid, or to pay, without that. These are who it is built for, not customers we have:

- **A freelancer** sends a client a link for an amount in USDT or BNB. The link names nobody. The client pays it and
  learns nothing about the freelancer's address, balance or other clients.
- **A small shop** makes a new link for each order, up to 64 a day, so nobody can count its sales from one address.
- **Someone paying a team** pays each person's link out of one deposit. The chain shows neither the people nor the
  amounts, so none of them can see what the others got.

The person paid needs no BNB first: 0xbow's relayer can register a new wallet for a small fee taken from the payment
(rehearsed, E-031). The run with real money cost 0.000126 BNB in all, the gas of three transactions and the relayer's fee
(E-024).

#### Use of v2 features (25%) — Use the SDK correctly and creatively in the core product flow.

The SDK is vendored unmodified from `0xbow-io/privacy-pools-v2-monorepo` at `c06c4b9`; CI checks its source tree hash.

| What you do | What the SDK does | Proven on |
|---|---|---|
| Get ready to deposit | `PoolSessionBuilder` with the SDK's own hooks for HTTP, RPC, the relayer and approval data, so all of its requests go over Nym ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkDeposits.ts#L321-L353)); `prepareRegisterKeystore` ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkDeposits.ts#L172-L178)) | BNB Chain mainnet, E-023 |
| Deposit BNB, or USDT | `prepareDeposit`, or `prepareYieldDeposit` for USDT, which earns interest on Aave while it is in the pool ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkDeposits.ts#L184-L199)) | BNB: BNB Chain mainnet, E-023. USDT: private copy, E-031 |
| Ask to be paid | `derivePaymentRequestKeyPair` makes a link's own key; `scanPaymentRequests` finds the money on your device ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/linkSecrets.ts#L79-L91)) | Sepolia, E-035 |
| Pay a person | `relayTransfer`: one note in, two out, the payment and your change ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkWithdrawals.ts#L184-L198)) | Sepolia, E-035 |
| Withdraw all of it, or a part | `relayWithdrawal`; for USDT, undone if less would arrive than the app showed ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkWithdrawals.ts#L157-L171)) | BNB: BNB Chain mainnet, E-024. USDT: private copy, E-031 |
| Be paid before owning any BNB | `relayRegisterAndWithdrawal` registers the new wallet with a signature instead of gas ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkWithdrawals.ts#L261-L273)). We withdraw nothing in that step, so the chain never shows the wallet beside the address it pays | Private copy, E-031 |
| Agree to a fee | `assertFeeCommitmentLive` and `assertDecodedPayoutRoutingMatchesQuote`, before the proof that commits to it is made ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkWithdrawals.ts#L236-L247)) | BNB Chain mainnet, E-024 |
| Take a deposit back, approved or not | `buildRagequitWitness`, `proveRagequit` ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/takeBack.ts#L40-L88)) | Sepolia, E-015 |
| Restore from 12 words | `scanCatchAll` tries your viewing key on every published note ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/recovery.ts#L44-L88)) | Sepolia, E-019 |

What we built on top of it is the link. The request sits after the `#` in its address, so opening it tells no server
what is in it ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/paymentLink.ts#L45-L63)), and its keys come from the 12 words, so a wallet restored on a new
device still finds what was paid to it (E-031, D-034).

#### User experience (20%) — Make the private flow easy to complete.

- **One route of seven steps:** Tunnel, Wallet, Fund, Deposit, Approval, Withdraw, Received. The wallet works out which
  one you are at from where your money is, so the next action is the one in front of you (D-026).
- **Paying takes one link,** opened or pasted. You see what arrives, the fee and what stays in the pool, then confirm. In
  the video's payment the payer read "You paid this link." 35 seconds after confirming, and the money was on the other
  screen after 68 (E-035).
- **No browser wallet to connect.** The app's own keys stay on your device, encrypted with your password, and 12 words
  bring them back (D-018).
- **No dead ends.** Every wait has a limit, and says what it is waiting for. When something fails, the app says whether
  anything was sent and what to do next.

#### Privacy design (15%) — Explain what stays private, what could still leak, and how the design reduces exposure.

**What stays private.** On the chain, which deposit a withdrawal came from; and when you pay through a link, who paid, who
was paid and how much. The chain shows only that a payment happened and what the relayer took. From the chain's RPC, the
approval service and the relayer: your IP.

**What could still leak** is [listed below](#what-could-still-leak), starting with the deposit itself, which is public.

**How the design reduces exposure:**

- **One way out.** A request goes over Nym or is not sent, and the browser refuses the rest.
- **Questions that are the same for everybody.** The relayer has to be told where the money goes. Nobody else is asked
  about your note, its root or your withdrawal: the wallet downloads the public lists and searches them on your device
  ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/wallet/networkWithdrawals.ts#L74-L78)). The chain's RPC does learn the wallet's own address, from reading its balance.
- **Nothing is fetched at the telling moment.** The proving files load with the page, so this site cannot tell when you
  withdraw or pay (D-032).
- **A new Nym identity each time the tunnel opens,** so an entry gateway cannot link your visits by it
  ([code](https://github.com/emmanuelist/cutout/blob/6c5fee338b2e56eac17072992a4f6bb77f507f85/apps/web/src/net/tunnel.ts#L254)).
- **A new wallet is registered on its own,** never together with the address you withdraw to, and the app says that
  waiting in between makes the two harder to connect (D-037).

#### Technical execution (10%) — Demonstrate a working, reliable implementation.

- **It is live,** and the flow above ran on it with real money.
- **On every push** CI runs the linter with zero warnings allowed, the type check, 403 unit tests, the build and 24 browser
  tests with the policy enforced, scans for secrets, and checks that the vendored SDK is unmodified (counts of 2026-12-25).
- **Failures are tested:** a tunnel that drops, an exit that stops answering, a device that wakes from sleep, a relayer
  that refuses, a fee that rose, a price that ran out, a reverted registration, an answer that was lost, and money that
  another device has already spent.
- **It failed closed with real money.** The first try at the BNB Chain deposit stopped with "Nothing was deposited." when
  the chain did not answer through the tunnel, and the chain confirmed that nothing had been sent (E-023).
- **`pnpm rehearse`** runs the app's own wallet code against the real contracts on a private copy of BNB Chain, from the
  deposit to the last withdrawal, once in USDT and once in BNB (E-031).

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
- **Some steps are slow.** 0xbow took up to 27 minutes to approve our real deposit on BNB Chain. On Sepolia, whose pool is
  larger, a new wallet needed between 3 and 12 minutes to download the pool's history through Nym before its first
  payment or withdrawal. On BNB Chain that download took about a minute (E-032, E-037).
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
node docs/check.mjs # reads the live site and both chains; needs no install
pnpm install        # also builds the vendored Privacy Pools SDK
pnpm dev            # http://localhost:5173
```

To try the whole flow for free, choose Sepolia in the wallet and send its address some test ETH. The wallet links to a
list of faucets.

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
docs/           STATE, PLAN, DECISIONS, EVIDENCE, CONTEXT, DESIGN, VIDEO, and check.mjs
```

## License

GPL-3.0-or-later ([LICENSE](LICENSE)). Cutout ships snarkjs (GPL-3.0) and serves the Privacy Pools
circuit files (GPL-3.0-or-later); the vendored SDK is MIT and keeps its own notice.
