import { createContext, useContext, useSyncExternalStore } from "react";
import type { Hex } from "viem";
import { readable } from "./format";
import { inCoins, useNetwork } from "./network";
import { coinOf, worth as worthOf } from "./wallet/coins";
import { Rates } from "./wallet/rates";

const Known = createContext(new Rates({ read: () => Promise.resolve(null), write: () => Promise.resolve() }));

/** What the open wallet knows of the worth of shares, on the chosen network. */
export const RatesProvider = Known.Provider;

/** How to write about every coin the pool takes. The chain's own coin has `amount` in `useNetwork`. */
export function useMoney() {
  const { network } = useNetwork();
  const rates = useContext(Known);
  const known = useSyncExternalStore(rates.subscribe, () => rates.state);
  const coin = (tokenId: Hex) => coinOf(network, tokenId);
  const rate = (tokenId: Hex) => known.get(coin(tokenId)?.tokenId ?? tokenId);

  /** What this much in the pool is worth. Undefined until the chain has said what a share is worth. */
  const worth = (units: bigint, tokenId: Hex) => {
    const one = coin(tokenId);
    const now = rate(tokenId)?.rate;
    return one && (now !== undefined || !one.vault) ? worthOf(one, units, now) : undefined;
  };
  /** An amount of a coin, exactly. */
  const amount = (wei: bigint, tokenId: Hex) => inCoins(wei, coin(tokenId)?.name ?? tokenId);
  /** An amount of a coin that came out of a sum with a rate, for reading. The chain's own coin has no rate. */
  const about = (wei: bigint, tokenId: Hex) => amount(coin(tokenId)?.vault ? readable(wei) : wei, tokenId);
  /** Shares as the pool counts them. */
  const shares = (units: bigint, tokenId: Hex) => inCoins(units, coin(tokenId)?.vault?.shares ?? tokenId);
  /** What this much in the pool is worth, for reading: in shares, while nothing better is known. */
  const held = (units: bigint, tokenId: Hex) => {
    const now = worth(units, tokenId);
    return now === undefined ? shares(readable(units), tokenId) : about(now, tokenId);
  };
  return { coin, rate, worth, amount, about, shares, held };
}
