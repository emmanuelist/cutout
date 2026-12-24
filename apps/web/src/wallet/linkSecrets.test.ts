import { mnemonicToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { CryptoService, EvmAddressFieldConverter, NoteComputationService, PoseidonHashService, type Hex, type NoteEvent } from "../sdk";
import { dayOf, FIRST_DAY, linkSecrets, openPayments, PER_DAY, unusedIndex } from "./linkSecrets";
import { FIELD } from "./paymentLink";
import { BSC, NATIVE } from "./networks";

// Well-known test phrases. They hold nothing anywhere.
const PAYEE = mnemonicToAccount("test test test test test test test test test test test junk");
const OTHER = mnemonicToAccount("legal winner thank year wave sausage worth useful legal winner thank yellow");
const LABEL: Hex = `0x${"12".repeat(32)}`;
const DAY = 86_400_000;
const USDT = BSC.coins[1]?.tokenId ?? NATIVE;

/** Pays a link exactly as withdraw.ts does, with only what the link itself holds. */
async function pay(link: { paymentId: Hex; noteAddressHash: Hex; paymentPubKey: Hex }, value: Hex = "0x5af3107a4000", token = NATIVE as Hex) {
  const hashService = await PoseidonHashService.create();
  const notes = new NoteComputationService({ hashService, cryptoService: new CryptoService() });
  const tokenId = new EvmAddressFieldConverter().toTokenIdField(token);
  const hint = hashService.hash([link.paymentId]);
  const { data } = notes.generatePaymentRequestNoteData({ noteAddressHash: link.noteAddressHash, value, tokenId, label: LABEL }, link.paymentPubKey, hint);
  const event: NoteEvent = { blockNumber: "0x10", txHash: `0x${"ab".repeat(32)}`, hint, ephemeralPubKey: `0x${data.slice(2, 66)}`, encryptedPayload: `0x${data.slice(66)}` };
  return { event, commitment: notes.computeFullCommitment({ noteAddressHash: link.noteAddressHash, value, tokenId, label: LABEL }) };
}

describe("what a payment link is made from", () => {
  it("is the same every time for one phrase, and different for every link, network and phrase", async () => {
    const [mine, again, sepolia, theirs] = await Promise.all([linkSecrets(PAYEE, 56), linkSecrets(PAYEE, 56), linkSecrets(PAYEE, 11155111), linkSecrets(OTHER, 56)]);
    expect(again.at(7)).toEqual(mine.at(7));
    const all = [mine.at(7), mine.at(8), sepolia.at(7), theirs.at(7)];
    for (const part of ["paymentId", "noteAddressHash", "paymentPubKey", "noteSecret"] as const) {
      expect(new Set(all.map((one) => one[part])).size).toBe(4);
    }
    for (const { paymentId, noteAddressHash, noteSecret } of all) {
      for (const value of [paymentId, noteAddressHash, noteSecret]) expect(BigInt(value)).toBeLessThan(FIELD);
    }
  });

  it("uses an index that a wallet restored on another day cannot hand out again", () => {
    const now = (FIRST_DAY + 3) * DAY + 5;
    expect(dayOf(now)).toBe(FIRST_DAY + 3);
    const taken: number[] = [];
    for (let i = 0; i < PER_DAY; i++) {
      const index = unusedIndex(taken, now);
      expect(index).toBeGreaterThanOrEqual(3 * PER_DAY);
      expect(index).toBeLessThan(4 * PER_DAY);
      taken.push(index ?? -1);
    }
    expect(new Set(taken).size).toBe(PER_DAY);
    // Restored on the same day, it knows nothing of earlier links, so the choice must not start over.
    expect(new Set(Array.from({ length: 20 }, () => unusedIndex([], now))).size).toBeGreaterThan(5);
    expect(unusedIndex(taken, now)).toBeUndefined();
    expect(unusedIndex(taken, now + DAY)).toBeGreaterThanOrEqual(4 * PER_DAY);
  });
});

describe("finding what was paid to a link", () => {
  it("opens the payment on this device, and the note can be spent", async () => {
    const secrets = await linkSecrets(PAYEE, 56);
    const link = secrets.at(9);
    const { event, commitment } = await pay(link);
    const [found, ...more] = openPayments([event], secrets, [3, 9], BSC);
    expect(more).toEqual([]);
    expect(found).toMatchObject({ index: 9, txHash: event.txHash });
    expect(found?.note).toMatchObject({ commitment, value: "0x5af3107a4000", label: LABEL, ownerAddress: PAYEE.address, noteSecret: link.noteSecret, tokenId: NATIVE });
  });

  it("says which coin it was paid in, and shows no token this app does not know as money", async () => {
    const secrets = await linkSecrets(PAYEE, 56);
    const [usdt, other] = await Promise.all([pay(secrets.at(9), "0x5", USDT), pay(secrets.at(9), "0x5", BSC.deployment.poolAddress)]);
    expect(openPayments([usdt.event, other.event], secrets, [9], BSC)).toMatchObject([{ note: { commitment: usdt.commitment, value: "0x5", tokenId: USDT } }]);
  });

  it("cannot be opened by the payer or by anyone else with the link", async () => {
    const [payee, payer] = await Promise.all([linkSecrets(PAYEE, 56), linkSecrets(OTHER, 56)]);
    const { event } = await pay(payee.at(9));
    expect(openPayments([event], payer, [9], BSC)).toEqual([]);
  });

  // The pool's encoding drops leading zeros, which one address in 256 has. The SDK must put them back.
  it("finds a payment whose note address starts with a zero", async () => {
    const secrets = await linkSecrets(PAYEE, 56);
    let index = 0;
    while (!secrets.at(index).noteAddressHash.startsWith("0x00")) index++;
    const { event } = await pay(secrets.at(index));
    expect(openPayments([event], secrets, [index], BSC)).toHaveLength(1);
  });

  it("finds it from the phrase alone, without any record of the link", async () => {
    const secrets = await linkSecrets(PAYEE, 56);
    const index = 5 * PER_DAY + 33;
    const [{ event }, stranger] = await Promise.all([pay(secrets.at(index)), linkSecrets(OTHER, 56).then((other) => pay(other.at(1)))]);
    const found = openPayments([stranger.event, event], secrets, secrets.used([stranger.event, event], (FIRST_DAY + 40) * DAY), BSC);
    expect(found.map((one) => one.index)).toEqual([index]);
  });
});
