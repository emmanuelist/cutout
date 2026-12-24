import { createContext, useContext } from "react";
import { formatEther } from "viem";
import { SEPOLIA, type Network } from "./wallet/networks";

const Chosen = createContext<Network>(SEPOLIA);

/** The network the open wallet works on. */
export const NetworkProvider = Chosen.Provider;

/** A non-breaking space keeps a number and its unit on one line. */
export const inCoins = (wei: bigint, coin: string) => `${formatEther(wei)}\u00a0${coin}`;

/**
 * The chosen network, and how to write about it. `amount` is in the chain's own coin; the others are
 * written by `useMoney`. `say` fills in {chain}, {coin}, {history},
 * {notes} and {approvals}, so a message is written once for every network.
 */
export function useNetwork() {
  const network = useContext(Chosen);
  const amount = (wei: bigint) => inCoins(wei, network.coin);
  const say = (text: string) =>
    text
      .replaceAll("{chain}", network.name)
      .replaceAll("{coin}", network.coin)
      .replaceAll("{history}", network.sizes.history)
      .replaceAll("{notes}", network.sizes.notes)
      .replaceAll("{approvals}", network.sizes.approvals);
  return { network, amount, say };
}
