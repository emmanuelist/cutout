import { describe, expect, it, vi } from "vitest";
import { Rates, type RatesJournal } from "./rates";
import { BSC, SEPOLIA } from "./networks";
import { RATE, USDT } from "./usdt.fixture";

function setup(change: Partial<RatesJournal> = {}) {
  const kept: { saved?: Parameters<RatesJournal["write"]>[0] } = {};
  const journal = {
    read: vi.fn<RatesJournal["read"]>(change.read ?? (() => Promise.resolve(kept.saved))),
    write: vi.fn<RatesJournal["write"]>(change.write ?? ((saved) => Promise.resolve(void (kept.saved = saved)))),
  };
  return { journal, kept, rates: new Rates(journal) };
}

describe("what a share is worth, as this device last read it", () => {
  it("is kept with its time, so amounts can be shown while the tunnel is closed", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const { rates, journal } = setup();
    const seen = vi.fn();
    rates.subscribe(seen);
    rates.learn(USDT.tokenId, RATE);
    expect(rates.of(USDT)).toBe(RATE);
    expect(seen).toHaveBeenCalledOnce();

    vi.setSystemTime(1_800_000_600_000);
    const later = new Rates(journal);
    expect(later.of(USDT)).toBeUndefined();
    await later.load();
    expect(later.state.get(USDT.tokenId)).toEqual({ rate: RATE, readAt: 1_800_000_000_000 });
    vi.useRealTimers();
  });

  it("does not let an old copy replace what was just read", async () => {
    const { rates, journal } = setup();
    rates.learn(USDT.tokenId, RATE);
    const other = new Rates(journal);
    other.learn(USDT.tokenId, RATE + 1n);
    await other.load();
    expect(other.of(USDT)).toBe(RATE + 1n);
  });

  it("still works on a device that cannot read or keep it", async () => {
    const broken = () => Promise.reject(new Error("disk"));
    const { rates } = setup({ read: broken, write: broken });
    await rates.load();
    rates.learn(USDT.tokenId, RATE);
    expect(rates.of(USDT)).toBe(RATE);
  });

  it("has none for the chain's own coin, which is held as it is", () => {
    const { rates } = setup();
    for (const { coins } of [BSC, SEPOLIA]) expect(rates.of(coins[0])).toBeUndefined();
  });
});
