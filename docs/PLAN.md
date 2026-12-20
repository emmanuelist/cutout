# Plan

Build window: 2026-12-15 12:00 UTC → 2027-01-15 23:59 UTC
Started: 2026-12-19 19:37 UTC
Deadline source: <https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon> (read 2026-12-19). Results 2027-01-22.
Buffer: 10% of the window, at least 2 hours and at most 24. Freeze: 80% of the window, or 48 hours before the deadline, whichever is later. All checkpoints count from `Started:`.

| # | Milestone | When | Exit criteria (a stranger could check these) | Due | Status |
|---|---|---|---|---|---|
| M0 | Rigged | 10% | D-001 recorded; riskiest dependencies spiked with evidence (E-001–E-003); app scaffold with a green gate; a hello-world deployed to production behind the enforced CSP; design direction locked before any product UI code (references in `internal/design/bar/`, three concepts, chosen by screenshot) | 2026-12-22 12:51 UTC | in progress |
| M1 | Walking skeleton | 40% | The deployed app, in a browser, over Nym: tunnel up, routing report live, BSC pool state read and seeded from the verified ASP snapshot, a Sepolia deposit made from the UI; the signature component renders real data, chosen from three variants | 2026-12-30 16:33 UTC | — |
| M2 | Core claim | 65% | A relayed withdrawal on BNB Chain mainnet from the deployed app, no wallet connected, every request over Nym, the CSP test green on the deployed URL; fail-closed shown live | 2027-01-06 11:39 UTC | — |
| M3 | UI pass | 75% | `impeccable critique` and `polish` findings fixed; motion pass done; `ui-audit.mjs` shows no FAIL lines on the deployed app; first screen scores 3 on benchmark's first-screen dimension against the best reference | 2027-01-09 04:53 UTC | — |
| M4 | Proof surface | freeze | README proof section; every claim has a verified row in docs/EVIDENCE.md; demo video recorded on the finished UI; benchmark run | 2027-01-13 23:59 UTC | — |
| M5 | Submitted | when preflight passes; deadline − buffer at the latest | HackQuest form submitted with the verbatim thesis, codebase, app website, X post and video links; preflight passed from a phone on cellular | 2027-01-14 23:59 UTC | — |

## Work items (sprint profile)

### M0 · Rigged

- [x] D-001 recorded and the riskiest dependencies spiked — done: E-001 (Nym 100/100), E-002 (Sepolia deposit → relayed withdrawal over Nym), E-003 (browser CSP enforcement)
- [x] Build rules, license, foundation docs, pre-commit guard, session clock — done when the cold-start test passes from the repo alone
- [ ] GitHub repo + CI (lint, typecheck, test, build, gitleaks on push) — done when a push runs CI green. Repo created private (D-008); CI lands with the scaffold, since the gate commands need `apps/web`
- [ ] Scaffold `apps/web` (Vite 8, React 19.3, TS 6.0.3) and vendor the SDK at c06c4b9 with its MIT notice — done when `pnpm lint --max-warnings=0 && pnpm typecheck && pnpm test && pnpm build` passes on a clean clone
- [ ] Hello-world deployed to production with the enforced CSP header — done when the CSP test (enforce mode) passes against the deployed URL and `ui-audit.mjs` finds the thesis in the served HTML
- [ ] Design direction locked (`/hackathon direction`) — done when DECISIONS records the chosen concept with screenshots of all three

### M1 · Walking skeleton

- [ ] (items written when M0 closes)

### M2 · Core claim

- [ ] (items written when M1 closes)
- [ ] BSC mainnet deposit (~0.02 BNB float) — only with the builder's explicit go-ahead; ragequit tested on Sepolia first

### Ops (people and outside answers)

- [ ] Ask the organizers in the BNB Hack Telegram: can one project win both the Nym and Privacy Pools prizes; AI-assistance policy; eligibility and KYC — owner: the builder; by 2026-12-23
- [ ] Make github.com/emmanuelist/cutout public before submitting (D-008) — done when the repo opens in a logged-out private window; by M5 (2027-01-14 23:59 UTC)

## Cut list

Things deliberately not being built. Each entry links the DECISIONS entry that cut it.

- (none yet)
