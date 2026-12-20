# State

Last verified: 2026-12-20 (CI on main; production checked from outside).

**Thesis:** No server sees both your IP and your withdrawal.
**Milestone:** M0 done 2026-12-20; now in M1 · Walking skeleton (checkpoint 2026-12-30 16:33 UTC) · **Deadline:** 2027-01-15 23:59 UTC (time left: the clock line)
**Next action:** the routed fetch and the Nym tunnel in the app, with our own HTTP client for the SDK (docs/PLAN.md, M1, second item). Design direction: D-011, `docs/DESIGN.md`.
**Blocked on:** nothing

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

## Deployed

| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| Hello-world, enforced CSP header (E-005) | Vercel production, deploys from `main` | https://cutout-zeta.vercel.app | 2026-12-20 |
| Source (private until submission, D-008) | GitHub | github.com/emmanuelist/cutout | 2026-12-20 |

## Broken or unverified

- The app is a static thesis page; no network code, tunnel or wallet yet. Its "Source" link 404s for visitors until the repo is public (D-008).
- The chosen design (D-011) is a prototype, not in the app yet. No link-preview image yet.
- The SDK runs on its own test page; the app does not import it yet. Withdrawal proofs (18–28 MB keys), phones, Safari and Firefox: unverified.
- BSC mainnet flow from Cutout: unverified (deposit held, D-007).
- BSC ASP approval time: unknown; only our own deposit can measure it.

## Claims not yet verified

- C-1 "No server sees both your IP and your withdrawal." — needs the deployed app: BSC mainnet withdrawal, CSP test on the deployed URL, artifacts preloaded, wallet-free withdrawal, fail-closed test.
- C-2 context line — needs the deployed routing report on BSC.

## Open questions

- Event rules not yet confirmed by the organizers (AI-assistance disclosure, eligibility) — the maintainer asks; tracked privately
- Will Privacy Pools change circuits or contracts over BN254 before 2027-01-15? — watch the monorepo and the team's channels weekly
