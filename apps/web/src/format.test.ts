import { describe, expect, it } from "vitest";
import { roundWei } from "./format";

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
