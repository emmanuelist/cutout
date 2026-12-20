# State

Last verified: 2026-12-20 (CI on main; production checked from outside).

**Thesis:** No server sees both your IP and your withdrawal.
**Milestone:** M0 done 2026-12-20; now in M1 · Walking skeleton (checkpoint 2026-12-30 16:33 UTC) · **Deadline:** 2027-01-15 23:59 UTC (time left: the clock line)
**Next action:** a Sepolia deposit from the app, its receipt read from the chain (docs/PLAN.md, M1, last item). Also open: the lens scene's frame rate on a real phone, read at `/?fps`. Design: D-011, D-017, `docs/DESIGN.md`.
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
| Nym tunnel in the deployed app: opens, reads a BNB Chain block through Nym, closes, reopens; nothing is sent when it is down | `e2e/tunnel.spec.ts` with `NYM_LIVE=full`; unit tests | E-007, D-014, D-015 |
| Live routing report in the deployed app: every request with host, route, status and time; direct connections listed | `e2e/tunnel.spec.ts` with `NYM_LIVE=light`; unit tests | E-008 |
| BNB Chain pool history read through Nym, both trees rebuilt and their roots confirmed onchain, saved copy rechecked on the next visit | `e2e/tunnel.spec.ts` with `NYM_LIVE=light`; unit tests on real leaves | E-010, D-016 |
| Lens scene in the deployed app: the user's own requests when the tunnel is open, a labelled replay when it is closed; pause and reduced motion work | `e2e/tunnel.spec.ts` with `NYM_LIVE=light`; unit tests | E-011, D-017 |
| The tunnel opens and reads a block on a real Android phone over mobile data, lighter mode (one run) | builder's phone | E-009 |

## Deployed

| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| Thesis page with the lens scene, Nym tunnel, checked pool state and routing report, enforced CSP header (E-011) | Vercel production, deploys from `main` | https://cutout-zeta.vercel.app | 2026-12-20 |
| Source (private until submission, D-008) | GitHub | github.com/emmanuelist/cutout | 2026-12-20 |

## Broken or unverified

- The app opens the tunnel and reads the pool; there is no wallet, balance or withdrawal yet. Its "Source" link 404s for visitors until the repo is public (D-008).
- No link-preview image yet. Lens scene frame rate on a real phone: unmeasured.
- The app uses the SDK to read and check the pool; keys and proofs still run only on the test page. The pool read on a phone: unverified. Withdrawal proofs (18–28 MB keys), proofs on phones, Safari and Firefox: unverified.
- The full tunnel opens but its requests time out on a line with less than about 98 KB/s of upload (E-008). The app then suggests the lighter tunnel. Full mode on a phone: unverified.
- BSC mainnet flow from Cutout: unverified (deposit held, D-007).
- BSC ASP approval time: unknown; only our own deposit can measure it.

## Claims not yet verified

- C-1 "No server sees both your IP and your withdrawal." — needs the deployed app: BSC mainnet withdrawal, CSP test on the deployed URL, artifacts preloaded, wallet-free withdrawal, fail-closed test.
- C-2 context line — needs the deployed routing report on BSC.

## Open questions

- Event rules not yet confirmed by the organizers (AI-assistance disclosure, eligibility) — the maintainer asks; tracked privately
- Will Privacy Pools change circuits or contracts over BN254 before 2027-01-15? — watch the monorepo and the team's channels weekly
