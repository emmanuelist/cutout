// The one Content-Security-Policy for Cutout. The preview server sends it, the hosting config
// sends it in production, and e2e/csp.spec.ts fails if the served header differs from it.
//
// It allows only what the page uses today: same-origin scripts, styles, images and fonts, and
// same-origin requests. The Nym tunnel adds exactly three things when it lands, each covered by
// the e2e test: 'wasm-unsafe-eval' in script-src, worker-src blob:, and the Nym validator and
// pinned gateways in connect-src. Never 'unsafe-inline', never 'unsafe-eval'.
export const CSP_DIRECTIVES = {
  "default-src": ["'none'"],
  "script-src": ["'self'"],
  "style-src": ["'self'"],
  "img-src": ["'self'"],
  "font-src": ["'self'"],
  "connect-src": ["'self'"],
  "manifest-src": ["'self'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
  "frame-ancestors": ["'none'"],
} as const satisfies Record<string, readonly string[]>;

function serialize(directives: Record<string, readonly string[]>): string {
  return Object.entries(directives)
    .map(([directive, sources]) => `${directive} ${sources.join(" ")}`)
    .join("; ");
}

export const CSP = serialize(CSP_DIRECTIVES);

// What the Privacy Pools SDK needs on top: WebAssembly, and the prover's blob: workers. Only the
// SDK test page is served with this until the app itself runs the SDK (e2e/sdk.spec.ts).
export const CSP_WITH_SDK = serialize({
  ...CSP_DIRECTIVES,
  "script-src": [...CSP_DIRECTIVES["script-src"], "'wasm-unsafe-eval'"],
  "worker-src": ["blob:"],
});
