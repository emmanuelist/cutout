import { describe, expect, it } from "vitest";
import { EvmPayoutRoutingCodec, HTTPRequestFailed, HTTPResponseError, type IHTTPClient, type WithdrawalRelayerQuote } from "../sdk";
import { checkQuote, spendsInHistory, spendsInLogs, watched } from "./networkWithdrawals";
import { BSC, isPoolAddress, NATIVE, SEPOLIA } from "./networks";

const SEPOLIA_DEPLOYMENT = SEPOLIA.deployment;
const SEPOLIA_RELAYER = SEPOLIA.relayer;

const TO = "0x00000000000000000000000000000000000000AA";
const routing = { recipient: TO, feeRecipient: SEPOLIA_RELAYER.address, feeAmount: 7n, nativeGas: 0n } as const;

function quote(route: Partial<typeof routing> | { nativeGas: bigint } | { recipient: `0x${string}` } = {}, change: object = {}, signed: object = {}) {
  return {
    txCost: "1",
    gasPrice: "1",
    feeAmount: "7",
    amountSent: "107",
    amountReceived: "100",
    feeCommitment: {
      data: new EvmPayoutRoutingCodec().encode({ ...routing, ...route }),
      asset: NATIVE,
      expiration: Date.now() + 60_000,
      feeAmount: "7",
      signedRelayerCommitment: "0x",
      recipient: TO,
      amountSent: "107",
      amountReceived: "100",
      extraGas: false,
      ...signed,
    },
    ...change,
  } as WithdrawalRelayerQuote;
}

describe("the relayer's price", () => {
  it("is accepted only when every part matches what was asked for", () => {
    expect(() => {
      checkQuote(quote(), 100n, TO);
    }).not.toThrow();
    for (const bad of [
      quote({ recipient: SEPOLIA_RELAYER.address }),
      quote({ nativeGas: 1n }),
      quote({}, { feeAmount: "8", amountSent: "108" }),
      quote({}, { amountSent: "108" }),
      quote({}, {}, { asset: SEPOLIA_DEPLOYMENT.poolAddress }),
      quote({}, {}, { expiration: Date.now() - 1 }),
    ]) {
      expect(() => {
        checkQuote(bad, 100n, TO);
      }).toThrow();
    }
  });

  it("tells a refusal from a lost answer", async () => {
    const after = async (error: Error) => {
      const { client, refusal, posted } = watched({ post: () => Promise.reject(error) } as unknown as IHTTPClient);
      expect(posted()).toBe(false);
      await expect(client.post("https://relayer", {})).rejects.toBe(error);
      expect(posted()).toBe(true);
      return refusal() !== undefined;
    };
    expect(await after(new HTTPResponseError(422, "Unprocessable"))).toBe(true);
    expect(await after(new HTTPResponseError(408, "Timeout"))).toBe(false);
    expect(await after(new HTTPResponseError(502, "Bad gateway"))).toBe(false);
    expect(await after(new HTTPRequestFailed("timed out"))).toBe(false);
  });
});

describe("the pool's public log", () => {
  const transacted = (hash: `0x${string}`) =>
    ({ eventName: "Transacted", transactionHash: hash, blockNumber: 9n, args: { outputCommitments: [2n], nullifierHashes: [3n], withdrawnValue: 107n } }) as const;
  const relayed = (hash: `0x${string}`) =>
    ({ eventName: "Relayed", transactionHash: hash, blockNumber: 9n, args: { _recipient: TO, _recipientAmount: 100n, _fee: 7n } }) as const;

  it("joins a withdrawal with the payment made in the same transaction, and no other", () => {
    expect(spendsInLogs([relayed("0x0b"), transacted("0x0a"), relayed("0x0a")])).toEqual([
      { nullifier: 3n, outputs: [2n], withdrawn: { hash: "0x0a", block: "0x9", total: "0x6b", paid: { to: TO, received: "0x64", fee: "0x7" } } },
    ]);
    expect(spendsInLogs([transacted("0x0a"), relayed("0x0b")])[0]?.withdrawn.paid).toBeUndefined();
    expect(spendsInLogs([transacted("0x0a"), relayed("0x0a"), relayed("0x0a")])[0]?.withdrawn.paid).toBeUndefined();
  });

  it("reads older withdrawals from 0xbow's history", () => {
    const row = { txHash: "0x0a", blockNumber: "0x9", withdrawnValue: "0x6b", outputCommitments: ["0x2"], nullifierHashes: ["0x3"] };
    const history = { transacts: [row, { ...row, txHash: null }] } as unknown as Parameters<typeof spendsInHistory>[0];
    expect(spendsInHistory(history)).toEqual([{ nullifier: 3n, outputs: [2n], withdrawn: { hash: "0x0a", block: "0x9", total: "0x6b" } }]);
  });
});

it("knows the addresses that must never be paid, on each network", () => {
  for (const network of [SEPOLIA, BSC]) {
    expect(isPoolAddress(network, "0x0000000000000000000000000000000000000000")).toBe(true);
    expect(isPoolAddress(network, network.deployment.poolAddress)).toBe(true);
    expect(isPoolAddress(network, network.relayer.processorAddress)).toBe(true);
    expect(isPoolAddress(network, TO)).toBe(false);
  }
  expect(isPoolAddress(SEPOLIA, BSC.deployment.poolAddress)).toBe(false);
});
