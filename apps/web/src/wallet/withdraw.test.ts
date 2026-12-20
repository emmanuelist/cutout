import { beforeAll, describe, expect, it } from "vitest";
import { depositAndKeys } from "./takeBack.fixture";
import { NoteMissing, readyWithdrawal, type PoolHistory } from "./withdraw";

let example: Awaited<ReturnType<typeof depositAndKeys>>;
beforeAll(async () => {
  example = await depositAndKeys();
});

const ready = (change: Partial<PoolHistory> = {}, approved = example.approved) =>
  readyWithdrawal(
    example.note,
    { ...example.keys, viewingPublicKey: example.viewingPublicKey },
    { ...example.history, ...change },
    approved,
  );

// The proof itself is made and verified in a real browser: e2e/sdk.spec.ts.
describe("getting ready to withdraw", () => {
  it("computes the three roots the pool will check", async () => {
    const { roots } = await ready();
    for (const root of Object.values(roots)) expect(root).toBeGreaterThan(0n);
    const another = await ready({ leaves: [...example.history.leaves].reverse().map((row, i) => ({ ...row, leafIndex: `0x${String(i)}` })) });
    expect(another.roots.state).not.toBe(roots.state);
    expect(another.roots.keystore).toBe(roots.keystore);
  });

  it("stops when the history, the keys or the approved list does not have us", async () => {
    const [deposit] = example.history.deposits;
    if (!deposit) throw new Error("no deposit");
    await expect(ready({ deposits: [] })).rejects.toBeInstanceOf(NoteMissing);
    await expect(ready({ deposits: [{ ...deposit, blockTimestamp: null }] })).rejects.toBeInstanceOf(NoteMissing);
    await expect(ready({ deposits: [{ ...deposit, blockTimestamp: "2026-12-01T00:00:00Z" }] })).rejects.toBeInstanceOf(NoteMissing);
    await expect(ready({ leaves: example.history.leaves.slice(0, 2) })).rejects.toBeInstanceOf(NoteMissing);
    await expect(ready({ keystoreLeaves: example.rows.slice(0, 2) })).rejects.toBeInstanceOf(NoteMissing);
    await expect(ready({}, [31n, 32n])).rejects.toBeInstanceOf(NoteMissing);
  });

  it("finds an approval that starts with a zero, as about one in three does", async () => {
    let found = example;
    while ((found.approved.at(-1) ?? 0n) >> 252n) found = await depositAndKeys();
    const keys = { ...found.keys, viewingPublicKey: found.viewingPublicKey };
    expect((await readyWithdrawal(found.note, keys, found.history, found.approved)).roots.approved).toBeGreaterThan(0n);
  });

  it("never pays out more than the note holds", async () => {
    const params = { processor: "0x01", data: "0x" } as const;
    const prepared = await ready();
    await expect(prepared.prove({ total: BigInt(example.note.value) + 1n, params })).rejects.toThrow(RangeError);
    await expect(prepared.prove({ total: 0n, params })).rejects.toThrow(RangeError);
  });
});
