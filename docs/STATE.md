# State

Last verified: 2026-12-24 (one wallet paying another on the deployed site, E-029; the idle-tunnel fix, live, E-027); 2026-12-21 (the private flow on BNB Chain mainnet, E-023 and E-024; live runs on Sepolia; deployed; CI on main).

**Thesis:** No server sees both your IP and your withdrawal.
**Milestone:** M0 and M1 done 2026-12-20; now in M2 · Core claim (checkpoint 2027-01-06 11:39 UTC) · **Deadline:** 2027-01-15 23:59 UTC (time left: the clock line)
**Next action:** the new video, with a payment between two people as its main moment; its plan is with the builder. Before filming: see whether the HackQuest entry's video link can be changed (it appears to be editable; not tried, and nothing in it was changed), and decide whether payments in USDT are built first (docs/CONTEXT.md, ppUSDT). Paying through a link is merged and live (D-034, D-035).
**Submission:** submitted 2026-12-22 (https://www.hackquest.io/projects/Cutout; Nym and Privacy Pools; video https://youtu.be/Ak5i4OaZXMA, 2:46). Run preflight on the live entry and keep links working through judging (results 2027-01-22). Improvements after submission only if HackQuest allows edits and the rules permit. Tunnel: D-027, D-031. Networks: D-025. Design: D-011, `docs/DESIGN.md`.
**Blocked on:** the builder's two answers above

## Works (verified 2026-12-20)

| Capability | Verified by | Evidence |
|---|---|---|
| Every dependency reachable over Nym from Node (100/100) | 20-run spike | E-001 |
| Register → deposit → ASP approval → relayed withdrawal on Sepolia, all over Nym, SDK 1.2.0 | `spikes/sepolia-gate/run.mjs`; receipts checked onchain | E-002 |
| mix-fetch in Chrome under an enforced CSP; direct requests blocked; worker bound by the policy | Playwright run | E-003 |
| BSC snapshot seeding: roots pass `isKnownRoot` on PoolVault and Keystore | cast calls | docs/CONTEXT.md |
| `apps/web` gate green from a clean clone: lint, typecheck, tests, build, CSP suite in enforce mode | CI on every push | E-004 |
| Vendored SDK builds on install, `src/` byte-for-byte upstream c06c4b9; its Poseidon matches circomlibjs's reference | CI tree-hash check; `src/sdk.test.ts` | E-004, D-009 |
| SDK in a browser bundle under the enforced policy: BSC session and a real deposit proof (Chromium) | `e2e/sdk.spec.ts` in CI | E-006, D-013 |
| Nym tunnel in the deployed app: opens, reads a BNB Chain block through Nym, closes, reopens; nothing is sent when it is down | `e2e/tunnel.spec.ts` with `NYM_LIVE=full`; unit tests | E-007, D-014, D-015 |
| Live routing report in the deployed app: every request with host, route, status and time; direct connections listed | `e2e/tunnel.spec.ts` with `NYM_LIVE=light`; unit tests | E-008 |
| Routing check, local build: through Nym an echo service saw a different address; three BNB Chain wallet requests timed directly and through Nym; the wallet's "Try a direct request" refused by the browser. Both pages' policies and the refusal also checked on the deployed site (ed748cb) | `e2e/measure.spec.ts` with `NYM_LIVE=light`; `e2e/csp.spec.ts`; unit tests | E-022, D-029 |
| BNB Chain pool history read through Nym, both trees rebuilt and their roots confirmed onchain, saved copy rechecked on the next visit | `e2e/tunnel.spec.ts` with `NYM_LIVE=light`; unit tests on real leaves | E-010, D-016 |
| Lens scene in the deployed app: the user's own requests when the tunnel is open, a labelled replay when it is closed; pause and reduced motion work | `e2e/tunnel.spec.ts` with `NYM_LIVE=light`; unit tests | E-011, E-012, D-017 |
| A wallet sealed on the device, and a real Sepolia deposit from the deployed app over Nym, shown from the chain's receipt | `e2e/deposit.spec.ts` with `SEPOLIA_FUNDER_KEY`; unit tests | E-013, D-018 |
| Approval status in the deployed app: a Sepolia deposit seen going from not approved to approved, on a list the chain confirms | `e2e/deposit.spec.ts` with `APPROVAL_MINUTES`; unit tests | E-014, D-019 |
| A deposit taken back from the pool in the deployed app, without needing approval, on Sepolia over Nym | `e2e/deposit.spec.ts` with `TAKE_BACK`; browser and unit tests | E-015, D-020 |
| A private withdrawal in the deployed app through 0xbow's relayer, on Sepolia over Nym: the new address got the exact amount and the depositor appears nowhere in the transaction | `e2e/deposit.spec.ts` with `WITHDRAW`; browser and unit tests | E-016, D-022 |
| Sending from the wallet's own address to another, over Nym, shown from the chain's copy of the transaction | `e2e/deposit.spec.ts` with `SEND`, on the deployed app; unit tests | E-018, D-023 |
| A fresh browser given only the 12 words finds an earlier deposit in the pool's public record, on the device, and takes it back, on Sepolia over Nym | `e2e/deposit.spec.ts` with `RESTORE`, local build and the deployed app; unit tests | E-019, D-024 |
| The wallet on BNB Chain beside Sepolia: an empty wallet reads its balance and the pool's minimum, searches the pool from its phrase and is refused a payment, over Nym, sending nothing | `e2e/deposit.spec.ts` with `BSC_READ`, on the deployed app; unit tests | E-020, D-025 |
| The wallet as one route of seven stops, the step chosen from where the money is; the tunnel closes itself when it goes silent. Live on Sepolia: deposit, approval, private withdrawal and take-back, each step on screen at 375 and 1440 | `e2e/deposit.spec.ts` with `APPROVAL_MINUTES`, `WITHDRAW`, `TAKE_BACK`, local build; unit tests | E-021, D-026, D-027 |
| The private flow on BNB Chain mainnet from the deployed app over Nym: a 0.02 BNB deposit, approved by 0xbow within 27 minutes, withdrawn to a new address through 0xbow's relayer; the depositor appears nowhere in the withdrawal. The first try failed closed and sent nothing | builder's Chrome; `cast` on both receipts, rechecked 2026-12-21 | E-023, E-024 |
| One wallet pays another inside the pool through a link, on Sepolia over Nym; the transaction names neither wallet nor the amount; the payee finds it, registers and withdraws to a new address | `e2e/payments.spec.ts` with `PAYER`, on the deployed app and a local build; unit tests | E-028, E-029, D-034 |
| A deposit whose receipt the servers no longer keep is shown with its amount and block; the live version before this said BNB Chain did not answer | the app's network code on both real chains, read-only; unit tests | E-030, D-036 |
| A tunnel left idle still works, on the deployed site: 4 of 4 after 150 s, where the earlier build failed 4 of 4; 30 minutes on the wallet page, visible or hidden, on a local build | paired live runs; unit tests | E-026, E-027, D-033 |
| The tunnel opens and reads a block on a real Android phone over mobile data, lighter mode (one run) | builder's phone | E-009 |

## Deployed

| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| Thesis page with the lens scene, Nym tunnel, the wallet on BNB Chain or Sepolia (deposits with approval status, private withdrawal, take-back, sending and restore from the phrase; proven on Sepolia), checked pool state and routing report, enforced CSP header (E-020) | Vercel production, deploys from `main` | https://cutout-zeta.vercel.app | 2026-12-21 |
| Source, public since 2026-12-21, tag `submission` (d04899a) | GitHub | github.com/emmanuelist/cutout | 2026-12-22 |

## Broken or unverified

- Deposits older than the free RPC servers keep receipts for (about 75 minutes on BNB Chain) are shown without their network fee (D-036). Checked on both real chains with the app's own code; not yet on the deployed site over Nym.
- Paying another person through a link (D-034) works on the deployed site, on Sepolia (E-029). Unverified: on BNB Chain, on a phone, and for a payee with no coins of their own, which can be proven only on BNB Chain with real money. On Sepolia a new payee waits for the pool's history twice, about 6 minutes each time, before their first withdrawal.
- On BNB Chain, deposit, approval and private withdrawal are proven (E-023, E-024); take-back, sending and restore only on Sepolia. A tunnel that goes silent is closed within about 2½ minutes (D-027, E-021); a download that stalls while the tunnel still answers small reads still waits out its own limit (up to 15 minutes).
- Lens scene on a phone: 56 frames/s with the tunnel closed (E-017); with it open, unmeasured.
- The app uses the SDK to read and check the pool; it also proves and sends Sepolia deposits and withdrawals. The pool read, a deposit and a withdrawal on a phone: unverified. Proofs on phones, Safari and Firefox: unverified.
- The tunnel can drop or fail to connect (2 of 3 live approval runs on 2026-12-20, cause not proven); the app then sends nothing and the user reopens it.
- The full tunnel opens but its requests time out on a line with less than about 98 KB/s of upload (E-008). The app then suggests the lighter tunnel. Full mode on a phone: unverified.
- From this machine, the deployed site's files sometimes fail to load (`ERR_SSL_PROTOCOL_ERROR`), and with them whichever browser test was running. On 2026-12-24 the same line also cut short 5 of 7 plain downloads from Cloudflare and npm in the same minute, so the line is at fault, at least then. Two cold judges on other runs saw the same error; their cause is not proven.
- Two deployed runs (E-016, E-019) ended on one browser console error: a TLS failure fetching this site's own small circuit file `/circuits/deposit/groth16_vkey.json` during the page-load download. The flow was unaffected (the file is fetched again when needed); the cause is not known.
- BSC ASP approval time: one measurement, at most 27 minutes (E-024).
- 0.00002035125 BNB of ours stays in the BNB Chain pool (less than the gas to take it back).

- One hidden-tab run of five still lost its exit, after 5.9 minutes; cause not proven (E-026). An exit can stop at any time; the app then sends nothing and the user reopens the tunnel.

## Claims not yet verified

- C-2 context line: the routing report on BNB Chain is in the builder's recording, not yet in docs/evidence/.

## Open questions

- Event rules not yet confirmed by the organizers (AI-assistance disclosure, eligibility) — the maintainer asks; tracked privately
- Will Privacy Pools change circuits or contracts over BN254 before 2027-01-15? — watch the monorepo and the team's channels weekly
