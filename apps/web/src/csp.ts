import { GATEWAYS, NYM_DIRECTORY } from "./net/gateways.ts";

// The one Content-Security-Policy for Cutout. The preview server sends it, the hosting config
// sends it in production, and e2e/csp.spec.ts fails if the served header differs from it.
//
// It allows only what the app uses: its own files; WebAssembly and workers for the Nym client and
// the prover; and, as the only outside connections, Nym's directory and the pinned entry gateways.
// The chain, the approval service and the relayer are not here on purpose: the browser refuses any
// direct request to them. Never 'unsafe-inline', never 'unsafe-eval'.
export const CSP_DIRECTIVES = {
  "default-src": ["'none'"],
  "script-src": ["'self'", "'wasm-unsafe-eval'"],
  "worker-src": ["'self'", "blob:"],
  "style-src": ["'self'"],
  "img-src": ["'self'"],
  "font-src": ["'self'"],
  "connect-src": ["'self'", NYM_DIRECTORY, ...GATEWAYS.map(({ host }) => `wss://${host}:9001`)],
  "manifest-src": ["'self'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
  "frame-ancestors": ["'none'"],
} as const satisfies Record<string, readonly string[]>;

export const CSP = Object.entries(CSP_DIRECTIVES)
  .map(([directive, sources]) => `${directive} ${sources.join(" ")}`)
  .join("; ");
