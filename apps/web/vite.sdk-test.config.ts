import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { CSP_WITH_SDK } from "./src/csp.ts";
import { sdkResolve } from "./vite.sdk.ts";

// Builds e2e/sdk on its own, the way the app is built, and serves it with the policy the app
// will need once it runs the SDK. Output goes to dist-sdk-test and is never deployed.
export default defineConfig({
  root: fileURLToPath(new URL("./e2e/sdk", import.meta.url)),
  publicDir: fileURLToPath(new URL("./public", import.meta.url)),
  resolve: sdkResolve,
  build: {
    target: "es2023",
    outDir: fileURLToPath(new URL("./dist-sdk-test", import.meta.url)),
    emptyOutDir: true,
  },
  preview: { headers: { "Content-Security-Policy": CSP_WITH_SDK } },
});
