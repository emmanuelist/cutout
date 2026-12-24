// The app's code runs as it is. Only the three files that reach outside are answered by world.ts, and
// `localStorage` is what a browser would give it, so that a wallet's records are sealed as they really are.
import { afterAll, vi } from "vitest";
import { stop } from "./world";

vi.mock("../src/net/routedFetch", async () => (await import("./world")).outside.routedFetch);
vi.mock("../src/net/tunnel", async () => (await import("./world")).outside.tunnel);
vi.mock("../src/net/sameOrigin", async () => (await import("./world")).outside.sameOrigin);

const kept = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => {
    kept.set(key, value);
  },
  removeItem: (key: string) => {
    kept.delete(key);
  },
  clear: () => {
    kept.clear();
  },
  key: (at: number) => [...kept.keys()][at] ?? null,
  get length() {
    return kept.size;
  },
});

afterAll(() => {
  stop();
});
