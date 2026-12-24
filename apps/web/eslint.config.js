import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

// One network path: app code never opens a connection itself. Every request will go through
// the routed fetch (src/net/), which is the only module allowed to touch these.
const NETWORK_GLOBALS = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"].map((name) => ({
  name,
  message: "Use the routed fetch in src/net/: every request goes over the Nym tunnel or same-origin.",
}));

export default tseslint.config(
  { ignores: ["dist", "dist-sdk-test", "playwright-report", "test-results"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.strictTypeChecked],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["error", { allowConstantExport: true }],
      "no-restricted-globals": ["error", ...NETWORK_GLOBALS],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...["@privacy-pools-v2/evm-sdk", "@privacy-pools-v2/core-sdk"].map((name) => ({
              name,
              message: "Import the SDK from src/sdk.ts, which prepares it for our CSP first.",
            })),
            {
              name: "@nymproject/mix-fetch",
              message: "Only src/net/tunnel.worker.ts runs the Nym client. Use routedFetch.",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        ...["window", "globalThis", "self"].map((object) => ({
          object,
          property: "fetch",
          message: "Use the routed fetch in src/net/.",
        })),
      ],
    },
  },
  {
    files: ["src/net/tunnel.worker.ts"],
    languageOptions: { globals: globals.worker },
    rules: { "no-restricted-imports": "off" },
  },
  { files: ["src/sdk.ts"], rules: { "no-restricted-imports": "off" } },
  {
    // Node-side config, the e2e suite and the rehearsal run outside the app; the e2e suite deliberately
    // tries direct requests to prove the CSP blocks them.
    files: ["*.config.ts", "vite.sdk.ts", "e2e/**/*.ts", "fork/**/*.ts"],
    languageOptions: { globals: globals.node },
    rules: { "no-restricted-globals": "off", "no-restricted-properties": "off" },
  },
);
