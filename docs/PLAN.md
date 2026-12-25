# Plan

Build window: 2026-12-15 12:00 UTC → 2027-01-15 23:59 UTC
Started: 2026-12-19 19:37 UTC
Submitted: 2026-12-22 on HackQuest (https://www.hackquest.io/projects/Cutout), tracks Nym and Privacy Pools; tag `submission` at d04899a. Submitted again 2026-12-25 with the new video and the new X post
Deadline source: <https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon> (read 2026-12-19). Results 2027-01-22.
Buffer: 10% of the window, at least 2 hours and at most 24. Freeze: 80% of the window, or 48 hours before the deadline, whichever is later. All checkpoints count from `Started:`.

| # | Milestone | When | Exit criteria (a stranger could check these) | Due | Status |
|---|---|---|---|---|---|
| M0 | Rigged | 10% | D-001 recorded; riskiest dependencies spiked with evidence (E-001–E-003); app scaffold with a green gate; a hello-world deployed to production behind the enforced CSP; design direction locked before any product UI code (three concepts rendered, chosen by screenshot, recorded in DECISIONS) | 2026-12-22 12:51 UTC | done 2026-12-20 |
| M1 | Walking skeleton | 40% | The deployed app, in a browser, over Nym: tunnel up, routing report live, BSC pool state read and seeded from the verified ASP snapshot, a Sepolia deposit made from the UI; the signature component renders real data, chosen from three variants | 2026-12-30 16:33 UTC | done 2026-12-20 |
| M2 | Core claim | 65% | A relayed withdrawal on BNB Chain mainnet from the deployed app, no wallet connected, every wallet request over Nym, the CSP test green on the deployed URL; fail-closed shown live | 2027-01-06 11:39 UTC | done 2026-12-21 (E-023, E-024); the policy on the deployed URL again on 2026-12-24 (E-034), the report on BNB Chain on 2026-12-25 (E-037) |
| M3 | UI pass | 75% | Design critique and polish findings fixed; motion pass done (reduced motion respected); automated first-screen audit passes on the deployed app (thesis in the served HTML, link-preview image, no sideways scroll at 375 px); first screen compared side by side with the best products in the category | 2027-01-09 04:53 UTC | done 2026-12-21 (7d66e81) |
| M4 | Proof surface | freeze | README proof section; every claim has a verified row in docs/EVIDENCE.md; demo video recorded on the finished UI; full pre-submission review done | 2027-01-13 23:59 UTC | done 2026-12-22; the proof surface rebuilt on the scored criteria on 2026-12-25 (D-041) |
| M5 | Submitted | when preflight passes; deadline − buffer at the latest | HackQuest form submitted with the verbatim thesis, codebase, app website, X post and video links; preflight passed from a phone on cellular | 2027-01-14 23:59 UTC | done 2026-12-22, and again 2026-12-25; without the check from a phone, which the builder dropped (D-028) |

## Work items (sprint profile)

### M0 · Rigged

- [x] D-001 recorded and the riskiest dependencies spiked — done: E-001 (Nym 100/100), E-002 (Sepolia deposit → relayed withdrawal over Nym), E-003 (browser CSP enforcement)
- [x] Build rules, license, foundation docs, pre-commit guard, session clock — done when the cold-start test passes from the repo alone
- [x] GitHub repo + CI (lint, typecheck, test, build, CSP suite, gitleaks on push) — done: private repo (D-008), CI green on `main` ([run 50621445448](https://github.com/emmanuelist/cutout/actions/runs/50621445448))
- [x] Scaffold `apps/web` (Vite 8, React 19.3, TS 6.0.3) and vendor the SDK at c06c4b9 with its MIT notice — done: E-004; gate green on a clean CI runner, vendored `src/` matches upstream tree hashes (D-009)
- [x] Hello-world deployed to production with the enforced CSP header — done: E-005; https://cutout-zeta.vercel.app serves the exact policy and passes the CSP suite (4/4), thesis in the served HTML
- [x] Design direction locked — done: D-011, with screenshots of all three concepts and the chosen one; rules in `docs/DESIGN.md`

### M1 · Walking skeleton

- [x] The SDK runs in a browser bundle — done: session and real deposit proof in Chromium under the enforced policy (E-006, D-013)
- [x] Routed fetch and tunnel in the app — done: open, read, close and reopen on the deployed app; the policy covers the Nym hosts; tests show nothing is sent with the tunnel down (E-007, D-014, D-015)
- [x] Live routing report — done: every request shows host, route, status and time from the routed fetch itself, with direct connections listed beside it (E-008)
- [x] BSC pool state seeded from the ASP snapshot — done: both roots, computed by the app, pass `isKnownRoot` in the deployed app (E-010, D-016)
- [x] The lens scene in the app, three variants on live requests — done when one is chosen, lines clear the labels at 320 and 375 px, and frame rate is measured on a real phone. Done: E-011, E-012, D-017
- [x] Sepolia deposit from the UI — done: the deployed app shows the chain's receipt (E-013, D-018)

### M2 · Core claim

- [x] (E-014) Approval status of a deposit in the app — done when a Sepolia deposit goes from "checking approval" to approved on a verified list, and an incomplete download never reads as pending
- [x] (E-015) Ragequit (taking a deposit back without approval) from the UI on Sepolia — done when the receipt is shown from the chain
- [x] (E-016) Relayed withdrawal from the UI on Sepolia — done when the recipient receives the funds and the receipt is shown from the chain; every circuit file self-hosted and downloaded on page load
- [x] (E-019) Restore a wallet from its phrase alone, on a clean browser — done when an earlier deposit is found again; also on the deployed app
- [x] (E-018) Send the wallet's own balance to another address, over Nym, on Sepolia — done when the recipient has it and the receipt is shown from the chain; needed before any real BNB goes in
- [x] (E-020, D-025) The wallet on BNB Chain, chosen in the wallet beside Sepolia — done when an empty wallet on the deployed app reads BNB Chain, searches the pool and is refused a payment, all over Nym, with nothing sent
- [x] (E-023, E-024) BSC mainnet deposit (~0.02 BNB float) — only with the builder's explicit go-ahead; ragequit tested on Sepolia first. Approved, then withdrawn privately
- [x] (E-028, E-029, D-034) Paying another person inside the pool through a link — done when it works on the deployed site, on Sepolia, and the transaction names neither wallet nor the amount
- [x] (E-031, E-034, D-037) USDT beside BNB on BNB Chain, for deposits, payment links, withdrawals and take-backs. Rehearsed on a private copy of BNB Chain; merged and on the deployed site since 2026-12-24, with the builder's go-ahead. Not proven with real money, and no payment with real money is planned (the builder, 2026-12-24)

### M3 · UI pass (the builder's direction, 2026-12-20)

- [x] One designed journey, not stacked panels: first visit → open the tunnel → make or restore a wallet → fund → deposit → approval → private withdrawal → money back. Done when a first-timer gets through it unaided on a phone, and each step says what happens next. Built and proven live on Sepolia (D-026, E-021); the real-phone walk-through was dropped by the builder (D-028)
- [x] No flat surface: every screen has the depth and identity of the lens scene (D-011, D-017). Done: every step at 375 and 1440 was compared with the best products in the category on 2026-12-21, and the eight fixes it led to are live (7d66e81)
- [x] (E-036) The filmed demo (M4). The first, with real BNB, went in with the entry on 2026-12-22. The second, one private payment on Sepolia and then the same BNB Chain recordings, replaces it (2026-12-25, `docs/VIDEO.md`)

### M4 · Proof surface

- [x] (E-037, D-041) README, site, plain-text page and the video's transcript answer every scored criterion of both tracks in the event's own words — done when `e2e/csp.spec.ts` finds all of them without JavaScript, and every new sentence has a verified row in EVIDENCE

### Ops (people and outside answers)

- [x] Make github.com/emmanuelist/cutout public before submitting (D-008) — done when the repo opens in a logged-out private window; by M5 (2027-01-14 23:59 UTC)

## Cut list

Things deliberately not being built. Each entry links the DECISIONS entry that cut it.

- A real-phone walk-through of the journey before the demo (D-028)
