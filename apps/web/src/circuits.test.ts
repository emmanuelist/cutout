import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SelfHostedCircuits } from "./circuits";

const fromDisk = async (path: string) =>
  new Uint8Array(await readFile(resolve(process.cwd(), `public${path}`)));

describe("self-hosted circuit files", () => {
  it.each(["deposit", "ragequit", "transact_1x1", "transact_1x2"])("the %s files we serve match the SDK's pinned hashes", async (circuit) => {
    const circuits = new SelfHostedCircuits(fromDisk);
    const files = await Promise.all([
      circuits.getWasm(circuit),
      circuits.getProvingKey(circuit),
      circuits.getVerificationKey(circuit),
    ]);
    for (const file of files) expect(file.length).toBeGreaterThan(0);
  });

  it("refuses a file with one changed byte", async () => {
    const circuits = new SelfHostedCircuits(async (path) => {
      const bytes = await fromDisk(path);
      bytes[100] = (bytes[100] ?? 0) ^ 1;
      return bytes;
    });
    await expect(circuits.getWasm("deposit")).rejects.toThrow("pinned SHA-256");
  });

  it("refuses a circuit the SDK does not pin", async () => {
    await expect(new SelfHostedCircuits(fromDisk).getWasm("../secret")).rejects.toThrow("pins no");
  });
});
