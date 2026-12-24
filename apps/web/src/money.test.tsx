import { act, cleanup, render, screen } from "@testing-library/react";
import type { Hex } from "viem";
import { afterEach, describe, expect, it } from "vitest";
import { Fee } from "./Fee";
import { RatesProvider, useMoney } from "./money";
import { NetworkProvider } from "./network";
import { BSC, NATIVE } from "./wallet/networks";
import { Rates } from "./wallet/rates";
import { RATE, USDT } from "./wallet/usdt.fixture";

afterEach(cleanup);

const unread = () => new Rates({ read: () => Promise.resolve(null), write: () => Promise.resolve() });
const known = () => {
  const rates = unread();
  rates.learn(USDT.tokenId, RATE);
  return rates;
};

/** What 20 USDT became in the pool (E-031). */
const SHARES = 19_872_252_095_766_040_679n;

function Held({ units, tokenId }: { units: bigint; tokenId: Hex }) {
  return <p role="note">{useMoney().held(units, tokenId)}</p>;
}
const text = () => screen.getByRole("note").textContent;
const show = (rates: Rates, units: bigint, tokenId: Hex) =>
  render(
    <NetworkProvider value={BSC}>
      <RatesProvider value={rates}>
        <Held units={units} tokenId={tokenId} />
        <p role="status">
          <Fee wei={22_842_000_000_000_001n} of={tokenId} />
        </p>
      </RatesProvider>
    </NetworkProvider>,
  );

describe("money in the pool, in words", () => {
  it("writes the chain's own coin to the last wei", () => {
    show(unread(), 20_000_000_000_000_001n, NATIVE);
    expect(text()).toBe("0.020000000000000001\u00a0BNB");
    expect(screen.getByRole("status").textContent).toBe("about 0.023\u00a0BNB exactly 22,842,000,000,000,001\u00a0wei");
  });

  it("writes USDT as what its shares are worth, and gives a fee in both", () => {
    show(known(), SHARES, USDT.tokenId);
    expect(text()).toBe("20\u00a0USDT");
    expect(screen.getByRole("status").textContent).toBe("about 0.023\u00a0USDT exactly 0.022842000000000001\u00a0ppUSDT");
  });

  it("calls shares shares until the chain has said what one is worth, and then changes by itself", () => {
    const rates = unread();
    show(rates, SHARES, USDT.tokenId);
    expect(text()).toBe("19.8723\u00a0ppUSDT");
    expect(screen.getByRole("status").textContent).toBe("0.022842000000000001\u00a0ppUSDT");
    act(() => {
      rates.learn(USDT.tokenId, RATE);
    });
    expect(text()).toBe("20\u00a0USDT");
  });
});
