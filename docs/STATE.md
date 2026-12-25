# State

Last verified: 2026-12-25 (the deployed site with the payment's four marks and every scored criterion on it, E-038; its routing report held against the browser's own network log on BNB Chain, E-037; the new video's file and public page, E-036); 2026-12-24 (a payment with a phone-size payee, E-032, and a device that is behind, E-033, both live on Sepolia; USDT on a private copy of BNB Chain, E-031; the deployed site, its policy and a full Sepolia history read over Nym, E-034, and a payment between two wallets on it, E-035); 2026-12-21 (the private flow on BNB Chain mainnet, E-023 and E-024).

**Thesis:** No server sees both your IP and your withdrawal.
**Milestone:** M0 to M5 done: submitted 2026-12-22, and again 2026-12-25 with the new video and X post · **Deadline:** 2027-01-15 23:59 UTC (time left: the clock line)
**Next action:** nothing is due before the results on 2027-01-22. Keep every link working until then: the site, the repository, both videos and both X posts. With the builder: the new description on the entry's page (the text is ready), and playing the new video signed out, with its captions. Only the open items below are left after that, and none starts without the builder's word. No payment with real money is planned (the builder, 2026-12-24), so USDT and a payment between two people stay unproven on BNB Chain itself, and no text may say otherwise.
**Submission:** https://www.hackquest.io/projects/Cutout, tracks Nym and Privacy Pools; its public page says it is submitted, last updated 2026-12-25 03:38 UTC (E-038). Video: https://youtu.be/y1V9nI8j984 (2:19, `docs/VIDEO.md`, with its words as text). X post: https://x.com/emmanuelcesc/status/2136308366016450849. The first video, https://youtu.be/Ak5i4OaZXMA (2:46), and the first X post are meant to stay up until the results. README, site and `llms.txt` answer every scored criterion in the event's words (D-041). Tunnel: D-027, D-031, D-033. Networks: D-025. Coins: D-037. Design: D-011, `docs/DESIGN.md`.
**Blocked on:** nothing

## On `main` and live (verified on the dates in `docs/EVIDENCE.md`)

| Capability | Verified by | Evidence |
|---|---|---|
| The private flow on BNB Chain mainnet from the deployed app over Nym: a 0.02 BNB deposit, approved within 27 minutes, withdrawn to a new address through 0xbow's relayer; the depositor appears nowhere in the withdrawal. The first try failed closed and sent nothing | builder's Chrome; `cast` on both receipts | E-023, E-024 |
| One wallet pays another inside the pool through a link, on Sepolia over Nym; the transaction names neither wallet nor the amount; the payee finds it, registers and withdraws to a new address | `e2e/payments.spec.ts` with `PAYER`; on the deployed site after the merge, both screens recorded | E-028, E-029, E-035, D-034 |
| Deposit, approval status, private withdrawal, take-back, sending, and restore from the 12 words, on Sepolia over Nym; an empty wallet on BNB Chain | `e2e/deposit.spec.ts` with its live options | E-013 to E-021, D-018 to D-025 |
| A deposit whose receipt the servers no longer keep is shown with its amount and block | the deployed app over Nym on BNB Chain; unit tests | E-030, D-036 |
| The Nym tunnel: opens, closes, reopens, works after 150 s idle (4 of 4), closes itself when it goes silent; nothing is sent when it is down; one run on a real Android phone | `e2e/tunnel.spec.ts` with `NYM_LIVE`; unit tests | E-007, E-009, E-026, E-027, D-027, D-033 |
| The routing report is true: on BNB Chain all 15 wallet requests of a session went over Nym, and Chromium's own network log names the same three direct hosts and none of the wallet's services; the log of a page that connects directly named them all | `e2e/report.spec.ts` with `REPORT_OUT`, the deployed site | E-037 |
| What anyone can check without the app: the live site's policy, the withdrawal on BNB Chain and the payment on Sepolia, searched for the people in them | `node docs/check.mjs` | E-038 |
| Live routing report and lens scene from the app's own requests; the routing check with an echo service that saw a different address | `e2e/tunnel.spec.ts`, `e2e/measure.spec.ts` with `NYM_LIVE` | E-008, E-011, E-017, E-022, D-029 |
| A payment whose payee has a phone's screen, goes dark for 3 minutes right after sending, and still ends with the money shown; the fee 22 to 41 s after registering instead of 5 to 8 minutes; the last run passed from start to finish | `e2e/payments.spec.ts` with `PAYER`, `PAYEE_DEVICE`, `SLEEPS`, local build | E-032, D-039, D-040 |
| A device whose money was spent from another device finds that out before sending, and finds what is left | `e2e/payments.spec.ts` with `OLD_COPY`, local build; unit tests | E-033, D-038 |
| USDT beside BNB on BNB Chain: deposit, payment link, withdrawal, take-back, with the app's own wallet code against the real contracts on a private copy of the chain: **not with real money**, not over Nym, no browser screen | `pnpm rehearse`; unit tests | E-031, D-037 |
| Both pages' enforced policies refuse a direct request; both pool trees rebuilt and their roots confirmed onchain | `e2e/csp.spec.ts`, `e2e/tunnel.spec.ts`; CI | E-003, E-005, E-010, D-016 |
| The gate from a clean clone; the vendored SDK is byte for byte upstream c06c4b9 | CI on every push to `main` | E-004, E-006, D-009 |

## Deployed

| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| The app at `main` (9ca1560, or later documents and wording) | Vercel production, deploys from `main` | https://cutout-zeta.vercel.app | 2026-12-25, E-038 |
| Source, public since 2026-12-21, tag `submission` (d04899a) | GitHub | github.com/emmanuelist/cutout | 2026-12-25 |

## Broken or unverified

- 0xbow's service sends only the first 5,000 leaves of a pool's history. Sepolia passed that on 2026-12-24; the app reads the rest from the chain, from one free server (D-040). BNB Chain had 1,118; past 5,000 the app could follow it only for about an hour, because no free server we know keeps older BNB Chain events.
- With real money on BNB Chain: only BNB deposit, approval and private withdrawal are proven. Unverified: a payment between two people, USDT, a payee with no coins of their own, take-back, sending and restore.
- On a real phone: only the tunnel and the scene are proven (E-009, E-012, E-017). The pool read, proofs, a deposit, a payment and the full tunnel are not. E-032 used a phone's screen, touch and browser name on a computer. Safari and Firefox: unverified.
- On Sepolia a new payee waits for the pool's history before the first withdrawal: 245, 704 and 718 s in three runs (E-032), 333 s for the file alone (E-034). Then they register.
- A tunnel can drop, lose its exit or fail to connect (E-026: one hidden tab of five, after 5.9 minutes); the app then sends nothing and the user reopens it. A silent one is closed within about 2½ minutes; a half silent one, which still answers some small reads, took more than five (E-032), and the page says to close it and open it again; a download that stalls while small reads are still answered waits up to 15 minutes. The full tunnel needs about 98 KB/s of upload (E-008).
- From this machine, the deployed site's files sometimes fail to load (`ERR_SSL_PROTOCOL_ERROR`). On 2026-12-24 the same line also cut short 5 of 7 plain downloads from Cloudflare and npm, so the line was at fault, at least then. Two cold judges elsewhere saw the same error, and two deployed runs (E-016, E-019) logged it once for `/circuits/deposit/groth16_vkey.json`; cause not proven.
- 0xbow's approval on BNB Chain: one measurement, at most 27 minutes (E-024). 0.00002035125 BNB of ours stays in that pool (less than the gas to take it back).

## Claims not yet verified

- None: C-1 to C-26 all have a verified row in `docs/EVIDENCE.md`.

## Open questions

- Event rules not yet confirmed by the organizers (AI-assistance disclosure, eligibility) — the maintainer asks; tracked privately
- Will Privacy Pools change circuits or contracts over BN254 before 2027-01-15? — watch the monorepo and the team's channels weekly
