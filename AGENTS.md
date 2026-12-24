# Cutout — build rules and pinned context

No server sees both your IP and your withdrawal.

Cutout — a Privacy Pools wallet for BNB Chain that sends every wallet request over the Nym mixnet.

**Read `docs/STATE.md` first.** It is the current truth: what works, what's deployed, what's next.
Proof for every claim is in `docs/EVIDENCE.md`. Local working notes and raw spike output stay in `internal/` (gitignored).

## This is NOT the stack you know

- **Privacy Pools v2 SDK 1.2.0 is not on npm.** It is vendored from `0xbow-io/privacy-pools-v2-monorepo`,
  branch `sdk-1.2.0`, commit `c06c4b9` (2026-12-10), packages `core-sdk` and `evm-sdk` (MIT). Read its
  source and `docs/tech-design/` before calling it. Memory of "Privacy Pools v1" APIs is wrong here.
- **mix-fetch 3.1.2 (Nym) runs the mixnet client in a `blob:` Web Worker** with the wasm embedded.
  Read `node_modules/@nymproject/mix-tunnel/README.md` and `dist/esm/types.d.ts` before using it.
- **Vite 8, React 19.3, TypeScript 6.0, ESLint 10.** Check installed types before writing any call.

## Repo layout

```text
apps/web            Vite + React single-page app; static, no backend [phase 1]
vendor/pp-sdk       Privacy Pools v2 core-sdk + evm-sdk at c06c4b9 (MIT), unmodified except as recorded in DECISIONS
spikes/             feasibility tests that gated the build (nym-connectivity, sepolia-gate, browser-csp)
docs/               STATE, PLAN, DECISIONS, EVIDENCE, CONTEXT (see the protocol below)
internal/           local working notes and raw spike output: gitignored, never committed
```

Run everything from the root, one command per job: `pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`,
`pnpm rehearse` (a private payment on a private copy of BNB Chain; about 4 minutes, spends nothing).

## Pinned versions

Looked up on 2026-12-20, never from memory. Re-check before any upgrade.

| | Pinned | Why / prohibition |
|---|---|---|
| Node | 26.15.1 (LTS, EOL 2029-04-30) | — |
| pnpm | 12.30.1 | the lockfile's manager; never switch |
| TypeScript | 6.0.3 | **not 7.x**: typescript-eslint 8.76.0 accepts `<6.1.0` |
| Vite | 8.4.4 | — |
| @vitejs/plugin-react | 6.3.1 | peer `vite ^8` |
| React / react-dom | 19.3.1 | — |
| viem | **2.45.3 exactly** | the SDK's exact pin; a second viem copy breaks types. Do not use 2.58.x |
| snarkjs | **0.7.5 exactly** | the SDK's pin; proof correctness is tied to it. Do not use 0.8.x |
| @nymproject/mix-fetch | 3.1.2 (mix-tunnel 0.3.7) | the version every spike passed on |
| Vitest | 5.1.2 | — |
| @playwright/test | 1.66.1 | — |
| ESLint / typescript-eslint | 10.17.0 / 8.76.0 | — |
| esbuild (spikes only) | 0.28.2 | — |
| Foundry's `anvil` (`pnpm rehearse` only) | 1.8.3 | installed on the computer, not by pnpm |

```bash
curl -s https://endoflife.date/api/nodejs.json | jq -r '[.[] | select(.lts != false)][0].latest'
npm view <pkg> version
npm view <pkg> peerDependencies
```

## Rules

1. **No mocks, no fake data, no demo mode.** Every value on screen comes from BNB Chain (via the RPC),
   the 0xbow ASP, the 0xbow relayer, or the user's own encrypted local state. The chain is authoritative
   for balances, roots and transactions; the ASP only for approval status, and only after the SDK checks
   its root onchain.
2. **Verify every SDK and contract call before writing it.** For the SDK, read the vendored source and
   its types. For contracts, read the vendored interfaces in the monorepo and confirm addresses onchain
   with `cast`. If a call cannot be verified, stop and say so.
3. **Phase-gated.** Build the current phase only, then stop for confirmation. Phases and exit criteria
   are in `docs/PLAN.md`; the current one is in `docs/STATE.md`.
4. **Every write persists, and what's shown is what was persisted:** a transaction is shown from its
   receipt, never from the object we sent.
5. **Tests cover failure paths:** mixnet down, a dead exit, the ASP unreachable, an expired quote, a
   relayer rejection, a reverted transaction.
6. **Nothing private is ever committed.** The repo will be public. No keys, no `.env`, no raw spike
   output, no IP addresses (spikes record only whether IPs differ). Working notes stay in
   `internal/`. Never bypass the pre-commit guard without the maintainer's say-so; never rewrite pushed history.
7. **Never cut scope silently.** Cuts are the user's decision. Present the tradeoff on technical merit
   and record an accepted cut in `docs/DECISIONS.md`.
8. **Complete, not just working.** No dead ends, stubs, placeholder text or "coming soon" on any route a
   judge can reach. Every failure has a message and a way out. The core claim has tests that fail if it
   stops being true. A clean clone runs from the README alone.
9. **Verify, never assume.** Facts, APIs, data shapes and versions are checked at their source first.
   Anything not yet checked is marked `unknown` and not built on.
10. **Never move real money without asking.** Every BNB Chain mainnet transaction (deposit, withdrawal,
    ragequit) needs the user's explicit go-ahead in that conversation, with the amount, the recoverable
    float and the non-recoverable cost stated. Sepolia is free and needs no approval.

## Cutout's own non-negotiables (each came from a failing spike run; see `spikes/` and docs/EVIDENCE.md)

These are what make the claim true. Breaking one breaks the product.

- **One network path.** Every request (RPC, ASP, relayer, circuit files) goes through one routed fetch:
  `mixFetch` for outside hosts, same-origin for our own static files. Nothing else calls `fetch`.
  viem uses `http(url, { fetchFn })`; the SDK gets `.withHttpClient()`, `.withRpcInteractor()` and
  `.withAspDataProvider()` (never also `aspUrl`). The one exception is the separate routing-check
  page, `/measure.html`, which connects directly to four named hosts, on request, to compare (D-029).
- **Strict CSP, enforced, tested.** `default-src 'none'; script-src 'self' 'wasm-unsafe-eval';
  worker-src 'self' blob:; connect-src 'self' https://validator.nymtech.net wss://<pinned gateways>`; no
  `unsafe-inline`, no `unsafe-eval`. Test it in enforce mode only (Chrome hides worker violations
  from report-only). The exact policy served today and how it grows is D-010; it lives in `apps/web/src/csp.ts`.
- **Fail closed.** If the tunnel is down, nothing is sent and the UI says so. Never fall back to clearnet.
- **Routing report is real.** Every request is recorded (host, route, status, time) from the routed
  fetch itself and shown to the user. Nym bootstrap (validator.nymtech.net) is listed as the declared
  clearnet exception.
- **Seed trees from the ASP snapshot, verified.** Rebuild both trees from the leaves and accept
  them only if the roots we compute pass `isKnownRoot` on PoolVault and Keystore (D-016). Cache it locally; refresh when older than ~1 h (the
  free BSC RPC serves only ~10,000 blocks of logs).
- **Warm before quoting.** Fetch the ASP approved list and sync state before requesting a relayer quote:
  quotes expire after 60 s.
- **Relay POSTs never retry**, except once on an instant (<1 s) "operation was canceled" (stale connection,
  request never sent).
- **Self-host circuit artifacts and preload them all at page load**, checked against the SDK's pinned
  SHA-256. Public IPFS gateways rate-limit (429).
- **Withdraw with no wallet connected.** The app secret is derived once and kept encrypted at rest.
- **Fresh Nym identity per session**, or one encrypted with `storagePassphrase`: a reused client identity
  lets a gateway link visits.
- **Honest approval state.** While the approved-list download is incomplete, show "checking approval",
  never "pending review".
- **Amounts are `bigint` wei end to end.** Never a float on the chain path.

## Frontend conventions

- **`docs/DESIGN.md` is the authority for every interface**, above any tool or library default. Build mobile-first
  at 375 px; screenshot 375 and 1440 before committing a UI change. Type sizes use `clamp()` with rem
  floors and ceilings.
- The design direction is D-011. Tokens go in `apps/web/src/styles/tokens.css`; token names are semantic and product-flavoured.
- The thesis, the context line and the lede are in the static `index.html`, so AI screens and link
  previews read them without JavaScript. The page has a link-preview image.
- Self-hosted fonts only; never a font CDN (the CSP blocks it anyway).
- Every animation respects `prefers-reduced-motion`.
- Every async call has a timeout, a visible state and a way out; no flow can strand in "loading".

## Verification before any gate

`pnpm lint --max-warnings=0` · `pnpm typecheck` · `pnpm test` · `pnpm build`, plus the CSP enforcement
test (Playwright, enforce mode) once the app makes network calls. All green before any phase closes;
CI runs the same commands on every push. After a change to code that moves money, also `pnpm rehearse`.

## License

GPL-3.0-or-later (`LICENSE`). Cutout ships snarkjs (GPL-3.0) and self-hosts the Privacy Pools circuit
artifacts (GPL-3.0-or-later); the vendored SDK is MIT and keeps its own notice. See D-004.

## Where things live

| Concern | File |
|---|---|
| Current truth: what works, what's deployed, what's next | docs/STATE.md (read it first) |
| Time left and current phase | the clock line printed at session start (.claude/hooks/clock.mjs) |
| Milestones, the build window and its checkpoints | docs/PLAN.md |
| Work items | the checklist in docs/PLAN.md (sprint profile) |
| Design direction, tokens and interface rules | docs/DESIGN.md |
| Why we chose what we chose | docs/DECISIONS.md (append-only) |
| Proof that things work, and every public claim it backs | docs/EVIDENCE.md (raw captures in docs/evidence/) |
| Demo and video scripts | docs/RUNOFSHOW.md, docs/VIDEO.md (written once the core claim works) |
| Verified facts about dependencies, and traps | docs/CONTEXT.md. Read it before touching any integration. |
| Local working notes, raw spike output | internal/ (gitignored) |

## Operating protocol

- **Start:** read docs/STATE.md and the clock line, then the open work items for the current milestone and the last 3 entries of docs/DECISIONS.md. Say the next action back before starting.
- **Work:** one item at a time. A small commit to main that passes the gate, with the evidence in the message.
- **Everything committed is public from the first commit:** files, messages and branch names. Private material lives in `internal/` from the moment it's created. Before every commit, read `git diff --cached --stat`. The `.githooks/pre-commit` guard blocks private paths and secrets; `--no-verify` needs the maintainer's explicit say-so. If something private is ever committed, stop and tell the maintainer before pushing.
- **Commit messages are public.** Say what changed and why, plainly. No remarks about other people or projects, no keys or private URLs, no claims the claims table hasn't verified.
- **Parallel agents** only on independent items with their own acceptance criteria, each in its own git worktree, each merged only when its gate is green. Never two agents on the demo path at once.
- **Before publishing** a post, README change, submission or video: every factual sentence in it has a `verified` row in the claims table in docs/EVIDENCE.md, re-checked against live state today.
- **Finish** (or `/foundation handoff`): append EVIDENCE and DECISIONS, update CONTEXT and the claims table, close work items with evidence, rewrite docs/STATE.md, commit.
- **Truth rule:** never write a claim into STATE, README, an issue or a PR that wasn't verified this session. Write "unverified" instead.
- **Decisions:** never relitigate an accepted decision without new evidence; supersede it with a new entry.
