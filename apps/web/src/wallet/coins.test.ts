import { describe, expect, it } from "vitest";
import { arrives, coinOf, leastDeposit, settles, unitsFor, worth } from "./coins";
import { BSC, NATIVE, SEPOLIA } from "./networks";
import { RATE, USDT } from "./usdt.fixture";

const [BNB] = BSC.coins;
const usdt = (text: string) => BigInt(text.replace(".", "").padEnd(text.indexOf(".") + 18, "0"));

describe("the coins the pool takes", () => {
  it("starts with the chain's own, and has USDT on BNB Chain only", () => {
    expect(BSC.coins.map(({ name }) => name)).toEqual(["BNB", "USDT"]);
    expect(SEPOLIA.coins.map(({ name }) => name)).toEqual(["test ETH"]);
    expect([BNB, SEPOLIA.coins[0]].map(({ tokenId, vault }) => [tokenId, vault])).toEqual([[NATIVE, undefined], [NATIVE, undefined]]);
  });

  it("finds a note's coin however its token is written, and does not guess at one it does not know", () => {
    expect(coinOf(BSC, USDT.tokenId)?.name).toBe("USDT");
    expect(coinOf(BSC, `0x${"0".repeat(24)}${USDT.tokenId.slice(2).toLowerCase()}`)?.name).toBe("USDT");
    expect(coinOf(BSC, NATIVE)).toBe(BNB);
    expect(coinOf(SEPOLIA, USDT.tokenId)).toBeUndefined();
  });
});

describe("what the pool holds, and what it is worth", () => {
  it("is the same amount for the chain's own coin, to the last wei", () => {
    for (const amount of [1n, 20_000_000_000_000_000n]) {
      expect([worth(BNB, amount, undefined), unitsFor(BNB, amount, undefined), arrives(BNB, amount, undefined)]).toEqual([amount, amount, amount]);
    }
  });

  it("is less than the USDT it stands for, because each share has earned interest", () => {
    const shares = unitsFor(USDT, usdt("5."), RATE);
    expect(shares).toBeLessThan(usdt("5."));
    // Never less than was asked for, and never more than a hair above it.
    expect(worth(USDT, shares, RATE)).toBeGreaterThanOrEqual(usdt("5."));
    expect(worth(USDT, shares, RATE) - usdt("5.")).toBeLessThan(20n);
  });

  it("promises no more than will arrive, in a figure short enough to read", () => {
    const shares = usdt("12.849410038218036778");
    const promised = arrives(USDT, shares, RATE);
    expect(promised).toBe(usdt("12.932"));
    expect(unitsFor(USDT, promised, RATE)).toBeLessThanOrEqual(shares);
    expect(arrives(USDT, 5n, RATE)).toBe(0n);
  });

  it("is never worked out from a rate nobody has read", () => {
    for (const convert of [worth, unitsFor, arrives, leastDeposit]) expect(() => convert(USDT, 1n, undefined)).toThrow("rate");
  });
});

describe("whether a link was paid in full", () => {
  it("allows shares a hair of difference, because their worth moves between two readings, and nothing else", () => {
    expect([1n, 0n, -1n].map((more) => settles(BNB, usdt("25.") + more, usdt("25.")))).toEqual([false, true, false]);
    expect(settles(USDT, usdt("24.9975"), usdt("25."))).toBe(true);
    // A year of interest later it is worth more, and was still paid in full.
    expect(settles(USDT, usdt("25.33"), usdt("25."))).toBe(true);
    expect(settles(USDT, usdt("24.97"), usdt("25."))).toBe(false);
  });
});

describe("the least a deposit can be", () => {
  it("is the pool's own figure for the chain's coin", () => {
    expect(leastDeposit(BNB, 20_000_000_000_000_000n, undefined)).toBe(20_000_000_000_000_000n);
  });

  it("is in whole cents of USDT, and still enough after the interest until it is sent", () => {
    // The pool takes 10 shares or more, which were worth 10.0643 USDT.
    expect(leastDeposit(USDT, usdt("10."), RATE)).toBe(usdt("10.07"));
    // Exactly on a cent there would be nothing to spare, so it asks for one more.
    expect(leastDeposit(USDT, usdt("10."), usdt("1.007"))).toBe(usdt("10.08"));
  });
});
