import { PoseidonHashService } from "@privacy-pools-v2/core-sdk";
import { describe, expect, it } from "vitest";

// The vendored SDK builds and runs: its Poseidon matches circomlibjs's own test vector
// (iden3/circomlibjs v0.1.7, test/poseidon.js), the hash that every commitment depends on.
describe("vendored Privacy Pools SDK", () => {
  it("hashes Poseidon(1, 2) to the circomlibjs reference value", async () => {
    const poseidon = await PoseidonHashService.create();
    expect(poseidon.hash(["0x1", "0x2"])).toBe(
      "0x115cc0f5e7d690413df64c6b9662e9cf2a3617f2743245519e19607a4417189a",
    );
  });
});
