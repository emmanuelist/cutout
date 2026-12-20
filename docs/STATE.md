# State

_Last verified: 2026-12-20 11:40 UTC at the first commit_

**Thesis:** No server sees both your IP and your withdrawal.
**Milestone:** M0 · Rigged (checkpoint 2026-12-22 12:51 UTC) · **Deadline:** 2027-01-15 23:59 UTC (time left: the clock line)
**Next action:** create the GitHub repo and CI, then scaffold `apps/web` and vendor the SDK (docs/PLAN.md, M0)
**Blocked on:** nothing

## Works (verified 2026-12-20)

| Capability | Verified by | Evidence |
|---|---|---|
| Every dependency reachable over Nym from Node (100/100) | 20-run spike | E-001 |
| Register → deposit → ASP approval → relayed withdrawal on Sepolia, all over Nym, SDK 1.2.0 | `spikes/sepolia-gate/run.mjs`; receipts checked onchain | E-002 |
| mix-fetch in Chrome under an enforced CSP; direct requests blocked; worker bound by the policy | Playwright run | E-003 |
| BSC snapshot seeding: roots pass `isKnownRoot` on PoolVault and Keystore | cast calls | docs/CONTEXT.md |

## Deployed

| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| (nothing yet) | | | |

## Broken or unverified

- No app code yet. The spikes are scripts, not the product.
- BSC mainnet flow from Cutout: unverified (deposit held, D-007).
- BSC ASP approval time: unknown; only our own deposit can measure it.
- BSC RelaySwaps address: docs and the team's test file disagree (not needed for withdrawals).

## Claims not yet verified

- C-1 "No server sees both your IP and your withdrawal." — needs the deployed app: BSC mainnet withdrawal, CSP test on the deployed URL, artifacts preloaded, wallet-free withdrawal, fail-closed test.
- C-2 context line — needs the deployed routing report on BSC.

## Open questions

- Event rules not yet confirmed by the organizers (AI-assistance disclosure, eligibility) — the maintainer asks; tracked privately
- Will Privacy Pools change circuits or contracts over BN254 before 2027-01-15? — watch the monorepo and the team's channels weekly
