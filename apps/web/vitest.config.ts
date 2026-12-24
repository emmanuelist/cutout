import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: "jsdom",
      include: ["src/**/*.test.{ts,tsx}"],
      // Many tests do the real cryptography, up to 3 s each here: a slower or busier computer needs longer than the usual 5 s.
      testTimeout: 30_000,
    },
  }),
);
