import { mnemonicToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { CryptoService, EvmAddressFieldConverter, NoteComputationService, PoseidonHashService, type Hex, type NoteEvent } from "../sdk";
import { protocolKeysOf } from "./keys";
import { Recovery, search, type History, type Search } from "./recovery";
import { BSC, NATIVE, SEPOLIA } from "./networks";
import { linkSecrets } from "./linkSecrets";

// A well-known test phrase. It holds nothing anywhere.
const PHRASE = "test test test test test test test test test test test junk";
const OTHER = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const at = "2026-12-20T10:00:00.000Z";
const LABEL: Hex = `0x${"12".repeat(32)}`;
const USDT = BSC.coins[1]?.tokenId ?? NATIVE;

/** Notes published exactly as the SDK publishes them, for the given viewing key. */
async function world() {
  const account = mnemonicToAccount(PHRASE);
  const keys = await protocolKeysOf(account);
  const otherKeys = await protocolKeysOf(mnemonicToAccount(OTHER));
  const hashService = await PoseidonHashService.create();
  const crypto = new CryptoService();
  const notes = new NoteComputationService({ hashService, cryptoService: crypto });
  const fields = new EvmAddressFieldConverter();
  const make = (value: bigint, viewing: Hex, label: Hex = LABEL, token: Hex = NATIVE) => {
    const tokenId = fields.toTokenIdField(token);
    const noteSecret = crypto.generateSecret();
    const noteAddressHash = notes.computeNoteAddressHash(fields.toField(account.address), noteSecret);
    const v: Hex = `0x${value.toString(16)}`;
    const commitment = notes.computeFullCommitment({ noteAddressHash, value: v, tokenId, label });
    const { hint, data } = notes.generateNoteData({ noteSecret, value: v, tokenId, label }, viewing);
    const event: NoteEvent = { blockNumber: "0x10", txHash: `0x${commitment.slice(2, 66).padEnd(64, "0")}`, hint, ephemeralPubKey: `0x${data.slice(2, 66)}`, encryptedPayload: `0x${data.slice(66)}` };
    return { commitment, event, nullifier: notes.computeNullifier(keys.privateNullifyingKey, commitment) };
  };
  return { account, keys, otherKeys, make };
}

const history = (deposits: Hex[], change: Hex[] = [], spent: Hex[] = [], returned: Hex[] = []): History => ({
  snapshotBlockNumber: "0x20",
  deposits: deposits.map((outputCommitment, i) => ({
    txHash: `0xd${String(i).padStart(63, "0")}`, logIndex: 0, depositAddress: NATIVE, outputCommitment, depositedValue: "0x1", fee: "0x0",
    blockNumber: "0x11", blockTimestamp: at, asset: NATIVE,
  })),
  transacts: [{
    txHash: `0xe${"0".repeat(63)}`, logIndex: 0, outputCommitments: change, nullifierHashes: spent, caller: NATIVE, withdrawnValue: "0x1",
    encryptedPayload: null, blockNumber: "0x12", blockTimestamp: at, asset: NATIVE,
  }],
  ragequits: returned.map((commitment) => ({
    txHash: `0xf${"0".repeat(63)}`, logIndex: 0, ragequitter: NATIVE, withdrawnValue: "0x1", commitment, nullifierHash: "0x1", label: "0x1",
    blockNumber: "0x13", blockTimestamp: at, asset: NATIVE,
  })),
});

describe("finding money with the recovery phrase", () => {
  it("opens only this wallet's notes, and rebuilds each one so it can be spent", async () => {
    const { account, keys, otherKeys, make } = await world();
    const mine = make(1_000_000n, keys.viewingPublicKey);
    const theirs = make(2_000_000n, otherKeys.viewingPublicKey);
    const result = await search([theirs.event, mine.event], history([mine.commitment, theirs.commitment]), keys, account.address, SEPOLIA);
    expect(result.found).toHaveLength(1);
    expect(result.found[0]).toMatchObject({ hash: `0xd${"0".repeat(63)}`, kind: "deposit", block: "0x11", at: Date.parse(at) });
    expect(result.found[0]?.note).toMatchObject({ commitment: mine.commitment, value: "0xf4240", tokenId: NATIVE, label: LABEL, ownerAddress: account.address });
    expect(result.upTo).toBe("0x20");
  });

  it("tells USDT from the chain's own coin, and names a token it cannot handle instead of showing it as either", async () => {
    const { account, keys, make } = await world();
    const other = BSC.deployment.poolAddress;
    const [bnb, usdt, unknown, spent] = [NATIVE, USDT, other, other].map((token) => make(5n, keys.viewingPublicKey, LABEL, token));
    if (!bnb || !usdt || !unknown || !spent) throw new Error("no note");
    const all = [bnb, usdt, unknown, spent];
    const past = history(all.map(({ commitment }) => commitment), [], [spent.nullifier]);
    const result = await search(all.map(({ event }) => event), past, keys, account.address, BSC);
    expect(result.found.map(({ note }) => [note.commitment, note.tokenId])).toEqual([[bnb.commitment, NATIVE], [usdt.commitment, USDT]]);
    expect(result.unknown?.map((token) => token.toLowerCase())).toEqual([other.toLowerCase()]);
  });

  it("finds the change a withdrawal left, and leaves out what was spent or taken back", async () => {
    const { account, keys, make } = await world();
    const withdrawn = make(5n, keys.viewingPublicKey);
    const change = make(3n, keys.viewingPublicKey);
    const returned = make(7n, keys.viewingPublicKey);
    const result = await search(
      [withdrawn.event, change.event, returned.event],
      history([withdrawn.commitment, returned.commitment], [change.commitment], [withdrawn.nullifier], [returned.commitment]),
      keys,
      account.address,
      SEPOLIA,
    );
    expect(result.found.map(({ note }) => note.commitment)).toEqual([change.commitment]);
    expect(result.found[0]).toMatchObject({ hash: `0xe${"0".repeat(63)}`, kind: "change" });
    expect(result.gone).toEqual([withdrawn.commitment, returned.commitment]);
  });

  it("finds what was paid to its links, with no record of them, and leaves out what was spent", async () => {
    const { account, keys } = await world();
    const links = await linkSecrets(account, 11155111);
    const hashService = await PoseidonHashService.create();
    const notes = new NoteComputationService({ hashService, cryptoService: new CryptoService() });
    const tokenId = new EvmAddressFieldConverter().toTokenIdField(NATIVE);
    const paid = (index: number, value: Hex) => {
      const { paymentId, noteAddressHash, paymentPubKey } = links.at(index);
      const { hint, data } = notes.generatePaymentRequestNoteData({ noteAddressHash, value, tokenId, label: LABEL }, paymentPubKey, hashService.hash([paymentId]));
      const event: NoteEvent = { blockNumber: "0x12", txHash: `0xe${"0".repeat(63)}`, hint, ephemeralPubKey: `0x${data.slice(2, 66)}`, encryptedPayload: `0x${data.slice(66)}` };
      const commitment = notes.computeFullCommitment({ noteAddressHash, value, tokenId, label: LABEL });
      return { event, commitment, nullifier: notes.computeNullifier(keys.privateNullifyingKey, commitment), secret: links.at(index).noteSecret };
    };
    const [kept, spent, phantom] = [paid(5, "0x1f4"), paid(70, "0x2"), paid(9, "0x3")];
    const events = [kept.event, spent.event, phantom.event];
    const result = await search(events, history([], [kept.commitment, spent.commitment], [spent.nullifier]), keys, account.address, SEPOLIA, links);
    expect(result.gone).toEqual([spent.commitment]);
    expect(result.found).toMatchObject([{ kind: "payment", hash: `0xe${"0".repeat(63)}`, note: { commitment: kept.commitment, value: "0x1f4", noteSecret: kept.secret } }]);
  });

  it("ignores a note the pool never recorded, and the same note published twice", async () => {
    const { account, keys, make } = await world();
    const phantom = make(9n, keys.viewingPublicKey);
    const real = make(4n, keys.viewingPublicKey);
    const result = await search([phantom.event, real.event, real.event], history([real.commitment]), keys, account.address, SEPOLIA);
    expect(result.found.map(({ note }) => note.commitment)).toEqual([real.commitment]);
  });
});

describe("the recovery steps", () => {
  const empty: Search = { found: [], gone: [], upTo: "0x1" };
  const sources = (change: object = {}) => ({
    reachable: () => true,
    notes: () => Promise.resolve([]),
    history: () => Promise.resolve(history([])),
    keys: () => Promise.reject(new Error("not needed")),
    links: () => Promise.reject(new Error("not needed")),
    owner: "0x00000000000000000000000000000000000000AA" as const,
    network: SEPOLIA,
    ...change,
  });

  it("asks for nothing while the tunnel is closed, and says so", async () => {
    let asked = false;
    const recovery = new Recovery(sources({ reachable: () => false, notes: () => ((asked = true), Promise.resolve([])) }), { read: () => Promise.resolve(null), write: () => Promise.resolve() });
    await recovery.find();
    expect(recovery.state.problem).toBe("unreachable");
    expect(asked).toBe(false);
  });

  it("keeps the last search sealed, and a failed one never replaces it", async () => {
    const disk: { saved: Search | null } = { saved: empty };
    const journal = { read: () => Promise.resolve(disk.saved), write: (s: Search) => ((disk.saved = s), Promise.resolve()) };
    const recovery = new Recovery(sources({ notes: () => Promise.reject(new Error("timed out")) }), journal);
    await recovery.load();
    expect(recovery.state.last).toEqual(empty);
    await recovery.find();
    expect(recovery.state).toMatchObject({ problem: "unreachable", last: empty, working: undefined });
  });
});
