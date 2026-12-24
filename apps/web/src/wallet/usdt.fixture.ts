import { formatTransactionReceipt, type RpcTransactionReceipt } from "viem";
import { BSC } from "./networks";
import receipts from "./usdt.fixture.json";

const [, usdt] = BSC.coins;
if (!usdt?.vault) throw new Error("BNB Chain has no USDT");

/** Test only: USDT as the app knows it. */
export const USDT = { ...usdt, vault: usdt.vault };

/** What one share was worth in USDT, read from BNB Chain on 2026-12-24. */
export const RATE = 1_006_427_721_193_873_280n;

/**
 * Receipts of the real contracts, made on a private copy of BNB Chain (E-031): 20 USDT put in, 7 shares
 * of it paid to a link, 5 USDT of those withdrawn, and the payer's rest taken back and turned into USDT.
 * Only the logs of the pool, the router, the relay contract and USDT itself are kept.
 */
export const receiptOf = (name: keyof typeof receipts) => {
  const { logs, ...receipt } = receipts[name];
  const { transactionHash, blockNumber } = receipt;
  return formatTransactionReceipt({ ...receipt, logs: logs.map((log) => ({ ...log, transactionHash, blockNumber })) } as unknown as RpcTransactionReceipt);
};
