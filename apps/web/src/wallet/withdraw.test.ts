import { beforeAll, describe, expect, it } from "vitest";
import { depositAndKeys } from "./takeBack.fixture";
import { CryptoService, EvmAddressFieldConverter, MerkleService, NoteComputationService, PoseidonHashService, type Hex } from "../sdk";
import { NATIVE } from "./networks";
import { NoteMissing, readyWithdrawal, type PoolHistory } from "./withdraw";
import { AlreadyPaid, AlreadySpent, Unregistered } from "./withdrawals";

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
    await expect(ready({}, [31n, 32n])).rejects.toBeInstanceOf(NoteMissing);
  });

  // The same recovery phrase on two devices: the other one's withdrawal is in the pool's record, not in ours.
  it("stops when the pool has recorded this money as spent or taken back already", async () => {
    const notes = new NoteComputationService({ hashService: await PoseidonHashService.create(), cryptoService: new CryptoService() });
    const ours = notes.computeNullifier(example.keys.privateNullifyingKey, example.note.commitment);
    const spent = (...nullifierHashes: Hex[]) => [{ nullifierHashes, outputCommitments: [], blockTimestamp: null }] as unknown as PoolHistory["transacts"];
    const back = (commitment: Hex) => [{ commitment }] as unknown as PoolHistory["ragequits"];
    await expect(ready({ transacts: spent("0x9", ours) })).rejects.toBeInstanceOf(AlreadySpent);
    await expect(ready({ ragequits: back(example.note.commitment) })).rejects.toBeInstanceOf(AlreadySpent);
    expect((await ready({ transacts: spent("0x9"), ragequits: back("0x9") })).registers).toBe(false);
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

describe("paying a link", () => {
  const params = { processor: "0x01", data: "0x" } as const;
  const bytes = (byte: string): Hex => `0x${byte.repeat(32)}`;
  const link = { amount: 1_000n, paymentId: bytes("0a"), noteAddressHash: bytes("1b"), paymentPubKey: bytes("2c") };

  it("never pays more than the note holds, with the fee on top", async () => {
    const prepared = await ready();
    const held = BigInt(example.note.value);
    await expect(prepared.prove({ total: 1n, params, pays: { ...link, amount: held } })).rejects.toThrow(RangeError);
    await expect(prepared.prove({ total: 1n, params, pays: { ...link, amount: 0n } })).rejects.toThrow(RangeError);
  });

  // The same amount from the same deposit to the same link makes the same note, and a note can be spent only once.
  it("refuses a payment the pool already holds, because the second one could never be spent", async () => {
    const hashService = await PoseidonHashService.create();
    const notes = new NoteComputationService({ hashService, cryptoService: new CryptoService() });
    const twin = notes.computeFullCommitment({
      noteAddressHash: link.noteAddressHash,
      value: "0x3e8",
      tokenId: new EvmAddressFieldConverter().toTokenIdField(NATIVE),
      label: example.note.label,
    });
    const transacts = [{ outputCommitments: [bytes("01"), twin], nullifierHashes: [], blockTimestamp: null }] as unknown as PoolHistory["transacts"];
    const prepared = await ready({ transacts });
    await expect(prepared.prove({ total: 1n, params, pays: link })).rejects.toBeInstanceOf(AlreadyPaid);
  });
});

describe("a wallet the pool has never seen", () => {
  it("proves against the key list as it will be, and says so", async () => {
    const without = example.rows.filter((_, index) => index !== 2).map((row, index) => ({ ...row, leafIndex: `0x${String(index)}` as const }));
    const prepared = await ready({ keystoreLeaves: without });
    expect(prepared.registers).toBe(true);
    // The root the caller compares with the chain is the one there now, before our key joins it.
    const trees = new MerkleService({ hashService: await PoseidonHashService.create() });
    expect(prepared.roots.keystore).toBe(BigInt(await trees.computeRoot(without.map(({ leaf }) => leaf as Hex))));
    expect((await ready()).registers).toBe(false);
  });

  it("cannot pay a link before its key is registered", async () => {
    const prepared = await ready({ keystoreLeaves: example.rows.slice(0, 2) });
    const link = { amount: 1n, paymentId: "0x1", noteAddressHash: "0x2", paymentPubKey: "0x3" } as const;
    await expect(prepared.prove({ total: 1n, params: { processor: "0x01", data: "0x" }, pays: link })).rejects.toBeInstanceOf(Unregistered);
  });
});
