import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { cspFor } from "./src/csp.ts";
import { sdkResolve } from "./vite.sdk.ts";

// The commit this site was built from, written into the static footer as build provenance.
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
  plugins: [
    react(),
    {
      // The footer is static HTML, readable without JavaScript, so the commit goes in at build time.
      name: "build-commit",
      transformIndexHtml: (html) => html.replaceAll("__BUILD_COMMIT__", buildCommit()),
    },
    {
      // The routing check has its own policy, as in production (vercel.json).
      name: "policy-per-page",
      configurePreviewServer(server) {
        server.middlewares.use((request, response, next) => {
          response.setHeader("Content-Security-Policy", cspFor(new URL(request.url ?? "/", "http://x").pathname));
          next();
        });
      },
    },
  ],
  resolve: sdkResolve,
  build: {
    target: "es2023",
    // The Nym client is one 18 MB module, loaded only when the tunnel is opened.
    chunkSizeWarningLimit: 20_000,
    rolldownOptions: { input: { main: "index.html", measure: "measure.html" } },
  },
  worker: { format: "es" },
  preview: {
    headers: {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  },
});
