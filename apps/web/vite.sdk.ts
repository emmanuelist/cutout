import { fileURLToPath } from "node:url";
import type { UserConfig } from "vite";

// How the vendored SDK is bundled for a browser; shared by the app and the SDK test page.
//
// The SDK uses only buildPoseidon from circomlibjs, but that package's entry point also loads
// EdDSA and contract generators, which need Node's Buffer and crash the page on load. Importing
// the Poseidon module itself (same package, same code) leaves them out, so no polyfill is needed.
export const sdkResolve = {
  alias: [
    {
      find: /^circomlibjs$/,
      replacement: fileURLToPath(
        new URL(
          "../../vendor/pp-sdk/core-sdk/node_modules/circomlibjs/src/poseidon_wasm.js",
          import.meta.url,
        ),
      ),
    },
  ],
} satisfies UserConfig["resolve"];
