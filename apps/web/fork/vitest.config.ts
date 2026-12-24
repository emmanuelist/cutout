import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "../vite.config.ts";

// The rehearsal on a private copy of BNB Chain. Not part of `pnpm test`: it needs Foundry's anvil, the
// free BNB Chain server and 0xbow's services. Each file gets a copy of its own, so they run side by side.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: { environment: "node", include: ["fork/**/*.fork.ts"], setupFiles: ["fork/setup.ts"], testTimeout: 600_000, hookTimeout: 120_000 },
  }),
);
