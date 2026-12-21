import { describe, expect, it } from "vitest";
import { Refused } from "./deposits";
import { feeRose, offerOf } from "./networkDeposits";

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
