import type { Hex } from "viem";
import type { Coin, Network } from "./networks";

const ONE = 10n ** 18n;
// The vault rounds down each time shares change hands. This many more always cover it.
const SPARE = 10n;
// Four decimals are enough to read, and what is promised is the figure on screen.
const READABLE = 10n ** 14n;
const CENT = 10n ** 16n;

/** The coin a note holds, or undefined for a token this app does not know. The SDK pads the token in what it finds. */
export const coinOf = ({ coins }: Pick<Network, "coins">, tokenId: Hex): Coin | undefined => coins.find((coin) => BigInt(coin.tokenId) === BigInt(tokenId));

const known = (rate: bigint | undefined): bigint => {
  if (rate === undefined) throw new Error("No rate has been read for this coin");
  return rate;
};

/**
 * What an amount in the pool is worth, rounded down. The pool counts USDT in shares, which slowly gain in
 * worth; `rate` is what one whole share is worth now. The chain's own coin is held as it is, and has none.
 */
export const worth = ({ vault }: Coin, units: bigint, rate: bigint | undefined): bigint => (vault ? (units * known(rate)) / ONE : units);

/** What has to leave the pool for this much to arrive. */
export const unitsFor = ({ vault }: Coin, amount: bigint, rate: bigint | undefined): bigint => {
  if (!vault) return amount;
  const now = known(rate);
  return (amount * ONE + now - 1n) / now + SPARE;
};

/** What is sure to arrive when this much leaves the pool. */
export const arrives = (coin: Coin, units: bigint, rate: bigint | undefined): bigint => {
  if (!coin.vault) return units;
  const least = worth(coin, units > SPARE ? units - SPARE : 0n, rate);
  return least - (least % READABLE);
};

/** Whether what arrived is what was asked for. The worth of shares moves between two readings, so for them a hair less still is. */
export const settles = ({ vault }: Coin, got: bigint, asked: bigint): boolean => (vault ? got * 1_000n >= asked * 999n : got === asked);

/** The least worth putting in, when the pool's own least is in shares: a whole number of cents, with room for a few days' interest. */
export const leastDeposit = (coin: Coin, minimum: bigint, rate: bigint | undefined): bigint => {
  if (!coin.vault) return minimum;
  const least = worth(coin, minimum, rate);
  return ((least + least / 5_000n) / CENT + 1n) * CENT;
};
