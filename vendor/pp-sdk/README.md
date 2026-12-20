# Vendored Privacy Pools v2 SDK

`core-sdk` and `evm-sdk` 1.2.0 from [0xbow-io/privacy-pools-v2-monorepo](https://github.com/0xbow-io/privacy-pools-v2-monorepo),
branch `sdk-1.2.0`, commit `c06c4b9` (2026-12-10). MIT; each package keeps its upstream `LICENSE`.
SDK 1.2.0 is not published to npm, so it is built here from source on `pnpm install`.

## What is unmodified

`src/`, `LICENSE`, `CHANGELOG.md`, `tsconfig.json` and `tsup.config.ts` are byte-for-byte upstream.
Check it yourself: git's tree hash of each `src/` matches upstream (CI runs this on every push).

```bash
git rev-parse HEAD:vendor/pp-sdk/core-sdk/src   # 69e93cc248df42c799b8c1437a5e423ceb8287ff
git rev-parse HEAD:vendor/pp-sdk/evm-sdk/src    # cd2d109b3c2749f7f17296485a14737082367da2
# upstream, in a clone of the monorepo:
git rev-parse c06c4b9:packages/core-sdk/src
git rev-parse c06c4b9:packages/evm-sdk/src
```

## What changed, in `package.json` only

- Removed the `@privacy-pools-v2/circuits` (core-sdk) and `@privacy-pools-v2/contracts` (evm-sdk)
  workspace dependencies: nothing in either package's `src/` or built output imports them.
- Pinned every dependency to the exact version upstream's `pnpm-lock.yaml` resolved at `c06c4b9`
  (the build the Sepolia run in docs/EVIDENCE.md E-002 used), including the build toolchain
  (tsup 8.5.1, TypeScript 5.9.2), so the SDK compiles exactly as upstream compiles it.
- Kept only the `build` script; dropped upstream's tests, lint and e2e tooling, which depend on
  other monorepo packages. Marked `private`.

See docs/DECISIONS.md D-005 and D-009.
