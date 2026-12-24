import { decodeFunctionData, erc20Abi } from "viem";
import { describe, expect, it } from "vitest";
import { Refused } from "./deposits";
import { feeRose, offerOf, readReceipt, recordIn, tokenOfferOf } from "./networkDeposits";
import { BSC, NATIVE } from "./networks";
import { receiptOf, USDT } from "./usdt.fixture";

const TO = "0x00000000000000000000000000000000000000AA";
const fees = { maxFeePerGas: 10n, maxPriorityFeePerGas: 1n };

describe("a payment's figures", () => {
  it("needs no room on top for an address without code, whatever its gas", () => {
    expect(offerOf(TO, "all", 3_000_000n, 207_391n, fees, false)).toMatchObject({ maxFee: 2_073_910n, leaves: 0n, runsCode: false });
  });

  it("sends everything down to the last wei when the whole fee is used", () => {
    const offer = offerOf(TO, "all", 1_000_000n, 21_000n, fees, false);
    expect(offer).toEqual({
      call: { to: TO, data: "0x", value: 790_000n, limit: { gas: 21_000n, ...fees } },
      to: TO,
      amount: 790_000n,
      tokenId: NATIVE,
      maxFee: 210_000n,
      leaves: 0n,
      runsCode: false,
    });
  });

  it("says what stays, and leaves room when the recipient runs code", () => {
    expect(offerOf(TO, 500_000n, 1_000_000n, 30_000n, fees, true)).toMatchObject({ maxFee: 360_000n, leaves: 140_000n, runsCode: true });
  });

  it("refuses what the balance cannot cover", () => {
    for (const [amount, balance] of [["all", 210_000n], ["all", 0n], [790_001n, 1_000_000n]] as const) {
      expect(() => offerOf(TO, amount, balance, 21_000n, fees, false)).toThrow(Refused);
    }
    expect(offerOf(TO, 790_000n, 1_000_000n, 21_000n, fees, false).leaves).toBe(0n);
  });

  it("stops when the network's price has more than doubled", () => {
    expect(feeRose(fees, { ...fees, maxFeePerGas: 20n })).toBe(false);
    expect(feeRose(fees, { ...fees, maxFeePerGas: 21n })).toBe(true);
  });
});

describe("a USDT payment's figures", () => {
  const price = (amount: bigint | "all", holds: bigint, balance: bigint) => tokenOfferOf(USDT, TO, amount, { holds, balance, needed: 50_000n, fees, runsCode: false });

  it("calls the token itself, and keeps the fee apart, in the chain's own coin", () => {
    const { call, ...offer } = price(5n, 12n, 600_000n);
    expect(offer).toEqual({ to: TO, amount: 5n, tokenId: USDT.tokenId, maxFee: 600_000n, leaves: 7n, runsCode: false });
    expect(call).toMatchObject({ to: USDT.vault.token, value: 0n, limit: { gas: 60_000n, ...fees } });
    expect(decodeFunctionData({ abi: erc20Abi, data: call.data })).toEqual({ functionName: "transfer", args: [TO, 5n] });
  });

  it("sends every last unit, since the fee does not come out of it", () => {
    expect(price("all", 12n, 600_000n)).toMatchObject({ amount: 12n, leaves: 0n });
  });

  it("refuses when either balance is too small", () => {
    for (const [amount, holds, balance] of [[13n, 12n, 600_000n], ["all", 0n, 600_000n], [5n, 12n, 599_999n]] as const) {
      expect(() => price(amount, holds, balance)).toThrow(Refused);
    }
  });
});

// Real contracts, on a private copy of BNB Chain (E-031): 20 USDT put in, 7 shares of it paid to a
// link, and the rest taken back and turned into USDT again.
describe("what a receipt says of USDT", () => {
  const PAYER = "0x2dB23bbB15C05a5B3d14a66BF410229A57E98F1a";
  const read = (name: Parameters<typeof receiptOf>[0]) => readReceipt(receiptOf(name), BSC, PAYER);

  it("has what the router took beside what the pool recorded", () => {
    expect(read("deposit")).toMatchObject({
      succeeded: true,
      fee: 929_933n * 50_000_000n,
      deposited: { value: 19_872252095766040679n, paid: 19_999980056735280248n },
    });
  });

  it("counts a deposit taken back in shares, and says what they were turned into", () => {
    expect(read("takeBack").returned).toMatchObject({ value: 12_849410038218036778n, to: PAYER });
    expect(read("unwrap").paid).toEqual({ to: PAYER, value: 12_931999307316501473n, tokenId: USDT.tokenId });
  });

  it("reads a payment from the token's own record, not from what we asked it to do", () => {
    const sent = receiptOf("send");
    expect(readReceipt(sent, BSC, sent.from).paid).toEqual({ to: PAYER, value: 50_000000000000000000n, tokenId: USDT.tokenId });
    // The same transfer, for a wallet that did not make it.
    expect(readReceipt(sent, BSC, TO).paid).toBeUndefined();
  });
});

describe("what the pool's public record says of a transaction", () => {
  // The first row is this project's own deposit on BNB Chain (E-023), as 0xbow's history has it.
  const DEPOSIT = "0xd2e2ac26108ffc647300ad97c64c6c92c05ea2fe48e5aea627ca08fe5b1a3f6d";
  const COMMITMENT = "7795710051436007492684666727553424707918110530123836119529984389502180627878";
  const history = {
    snapshotBlockNumber: "141218931",
    deposits: [{ txHash: DEPOSIT, outputCommitment: COMMITMENT, depositedValue: "20000000000000000" }],
    ragequits: [{ txHash: "0x0b", commitment: "42", withdrawnValue: "5", ragequitter: TO }],
  } as unknown as Parameters<typeof recordIn>[0];

  it("finds a deposit and a take-back by their transaction", () => {
    const deposited = { value: 20_000_000_000_000_000n, commitment: BigInt(COMMITMENT) };
    expect(recordIn(history, DEPOSIT, 140_689_053n)).toEqual({ succeeded: true, deposited });
    expect(recordIn(history, "0x0B", 140_689_053n)).toEqual({ succeeded: true, returned: { value: 5n, commitment: 42n, to: TO } });
  });

  it("says a transaction did nothing only when the record goes that far", () => {
    expect(recordIn(history, "0x0c", 141_218_931n)).toEqual({ succeeded: false });
    expect(() => recordIn(history, "0x0c", 141_218_932n)).toThrow("does not reach");
  });

  it("does not say so while a row is missing, or has no transaction to compare", () => {
    const partial = { ...history, deposits: [{ ...history.deposits[0], txHash: null }] } as unknown as typeof history;
    expect(() => recordIn(partial, DEPOSIT, 140_689_053n)).toThrow("incomplete");
    const dropped = { ...history, drops: { deposits: { dropped: 1, earliestDroppedBlock: null } } } as typeof history;
    expect(() => recordIn(dropped, "0x0c", 140_689_053n)).toThrow("incomplete");
  });
});
