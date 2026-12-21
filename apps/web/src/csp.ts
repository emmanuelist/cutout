import { GATEWAYS, NYM_DIRECTORY } from "./net/gateways.ts";

/**
 * The routing check (measure.html) also connects directly to these, and only these, to compare
 * with Nym (D-029). The wallet page never allows them. src/measure/flows.ts is tested to match.
 */
export const MEASURE_ORIGINS = [
  "https://api.ipify.org",
  "https://bsc-rpc.publicnode.com",
  "https://api-v2.0xbow.io",
  "https://relayer-v2-prod-149184580131.us-east1.run.app",
] as const;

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

/** The routing check's policy: the wallet's, plus direct connections to the measured hosts only. */
export const MEASURE_CSP = Object.entries({
  ...CSP_DIRECTIVES,
  "connect-src": [...CSP_DIRECTIVES["connect-src"], ...MEASURE_ORIGINS],
})
  .map(([directive, sources]) => `${directive} ${sources.join(" ")}`)
  .join("; ");

/** The routing check's one served path; vercel.json gives it MEASURE_CSP and every other path CSP. */
export const MEASURE_PATH = "/measure.html";

/** The policy for a served path (query string ignored): the routing check's, or the wallet's. */
export const cspFor = (path: string) => (path.split("?")[0] === MEASURE_PATH ? MEASURE_CSP : CSP);
