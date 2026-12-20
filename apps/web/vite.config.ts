import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { CSP } from "./src/csp.ts";
import { sdkResolve } from "./vite.sdk.ts";

// The commit this bundle was built from, shown in the page footer as build provenance.
function buildCommit(): string {
  const fromCi = process.env.GITHUB_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromCi) return fromCi.slice(0, 7);
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

export default defineConfig({
  plugins: [react()],
  resolve: sdkResolve,
  define: {
    __BUILD_COMMIT__: JSON.stringify(buildCommit()),
  },
  build: {
    target: "es2023",
  },
  preview: {
    headers: {
      "Content-Security-Policy": CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  },
});
