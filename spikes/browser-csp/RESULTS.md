# Browser enforcement test — 2026-12-20 (Chrome via Playwright, mix-fetch 3.1.2)

Enforced policy: `connect-src 'self' https://validator.nymtech.net wss://nym-gateway-01.swisscryptonodes.ch:9001`
plus `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; img-src 'self'`, gateway pinned
with `preferredGateway`.

| Check | Result |
|---|---|
| Tunnel up in the browser | PASS, 11.2 s |
| Over Nym: echo / BSC RPC eth_blockNumber / ASP /public-key / prod relayer /v1/details | PASS, 5.7 / 5.6 / 6.9 / 8.0 s |
| Direct fetch to RPC, ASP, relayer, echo | blocked by connect-src (4/4) |
| XHR, sendBeacon, WebSocket, <img> to the same hosts | blocked (violations recorded; network log shows `FAILED csp`) |
| After disconnectMixTunnel | mixFetch refuses ("tunnel not ready: Shutdown"); nothing sent |
| Network log (all requests that left the browser) | only validator.nymtech.net (+ the pinned gateway WebSocket) |
| Same page, `connect-src 'self'` only | tunnel fails at its first Nym directory request; zero requests leave → the blob Web Worker IS under the page policy |

Notes
- Chrome does not deliver the worker's violations to the page's `securitypolicyviolation` listener or console;
  a report-only discovery pass therefore shows nothing. Use the enforced policy as the test.
- The Nym client restores keys from IndexedDB ("attempting to restore old unencrypted data"): a reused client
  identity lets the gateway link visits. Cutout should use `storagePassphrase` or a fresh identity per session.
- The policy has to allow `wasm-unsafe-eval` (wasm) and `blob:` workers. No `unsafe-eval`, no `unsafe-inline`.
