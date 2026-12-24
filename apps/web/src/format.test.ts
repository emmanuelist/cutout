import { describe, expect, it } from "vitest";
import { readable, roundUp, roundWei } from "./format";

describe("roundWei", () => {
  it("keeps two significant digits, rounding half up, in integers", () => {
    expect(roundWei(3_016_001_248n)).toBe(3_000_000_000n);
    expect(roundWei(505_267_850_000n)).toBe(510_000_000_000n);
    expect(roundWei(995_000_000n)).toBe(1_000_000_000n);
  });

  it("leaves small and zero amounts exactly as they are", () => {
    expect(roundWei(0n)).toBe(0n);
    expect(roundWei(42n)).toBe(42n);
  });
});

describe("roundUp", () => {
  it("never asks for less than is needed", () => {
    expect(roundUp(3_718_000_000_000n)).toBe(3_800_000_000_000n);
    expect(roundUp(3_700_000_000_000n)).toBe(3_700_000_000_000n);
    expect(roundUp(25_500_000_000_000_000_001n, 3)).toBe(25_600_000_000_000_000_000n);
    expect(roundUp(7n)).toBe(7n);
    expect(roundUp(0n)).toBe(0n);
  });
});

describe("readable", () => {
  it("keeps four decimals of an amount worked out from a price, and two digits of a tiny one", () => {
    expect(readable(19_999_980_056_735_280_248n)).toBe(20_000_000_000_000_000_000n);
    expect(readable(5_000_049_999_999_999_999n)).toBe(5_000_000_000_000_000_000n);
    expect(readable(5_000_050_000_000_000_000n)).toBe(5_000_100_000_000_000_000n);
    expect(readable(123_456_789_000_000n)).toBe(120_000_000_000_000n);
    expect(readable(0n)).toBe(0n);
  });
});
