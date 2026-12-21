import { encodeAbiParameters, encodeEventTopics, pad, RpcRequestError, TimeoutError, type TransactionReceipt } from "viem";
import { beforeEach, describe, expect, it } from "vitest";
import { InvalidPhrase, protocolKeysOf, walletFrom, WrongPassword } from "./keys";
import { newPhrase } from "./phrase";
import { NATIVE, SEPOLIA } from "./networks";

const SEPOLIA_DEPLOYMENT = SEPOLIA.deployment;
import { asRefusal, poolEvents as abi, readReceipt } from "./networkDeposits";
import { Wallet } from "./wallet";

// A well-known public test phrase and its first address, from the Hardhat and Foundry docs.
const PHRASE = "test test test test test test test test test test test junk";
const ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

const everythingStored = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i) ?? "")).join();

beforeEach(() => {
  localStorage.clear();
});

describe("the wallet", () => {
  it("gives the standard Ethereum address for a phrase, however it was typed", () => {
    expect(walletFrom(PHRASE).address).toBe(ADDRESS);
    expect(walletFrom(`  ${PHRASE.toUpperCase().replaceAll(" ", "\n ")} `).address).toBe(ADDRESS);
    expect(() => walletFrom(PHRASE.replace("junk", "test"))).toThrow(InvalidPhrase);
    expect(newPhrase().split(" ")).toHaveLength(12);
    expect(newPhrase()).not.toBe(newPhrase());
  });

  it("derives the same pool keys every time, so the phrase alone brings a deposit back", async () => {
    const keys = await protocolKeysOf(walletFrom(PHRASE).account);
    expect(await protocolKeysOf(walletFrom(PHRASE).account)).toEqual(keys);
    expect(await protocolKeysOf(walletFrom(newPhrase()).account)).not.toEqual(keys);
  });

  it("stores the phrase only sealed, and opens it again only with the password", async () => {
    const wallet = new Wallet();
    await wallet.save(PHRASE, "a long password");
    expect(wallet.state.phase).toBe("open");
    const stored = everythingStored();
    for (const secret of ["junk", "a long password", ADDRESS.slice(2).toLowerCase()]) {
      expect(stored.toLowerCase()).not.toContain(secret);
    }
    const later = new Wallet();
    expect(later.state.phase).toBe("locked");
    await expect(later.unlock("another password")).rejects.toThrow(WrongPassword);
    expect(later.state.phase).toBe("locked");
    await later.unlock("a long password");
    expect(later.state).toMatchObject({ phase: "open", wallet: { address: ADDRESS } });
  }, 30_000);

  it("seals deposit records so that only the same phrase can read them", async () => {
    await walletFrom(PHRASE).storage.set("records", [{ noteSecret: "0x5ec4e7" }]);
    expect(everythingStored()).not.toContain("5ec4e7");
    expect(await walletFrom(PHRASE).storage.get("records")).toEqual([{ noteSecret: "0x5ec4e7" }]);
    expect(await walletFrom(newPhrase()).storage.get("records")).toBeNull();
  });
});

describe("what the chain says", () => {
  const log = (address: string) => ({
    address,
    topics: encodeEventTopics({ abi, eventName: "Deposited", args: { asset: NATIVE, caller: SEPOLIA_DEPLOYMENT.entrypointAddress } }),
    data: encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [42n, 5n]),
  });
  const receipt = (...logs: unknown[]) =>
    ({ status: "success", blockNumber: 7n, gasUsed: 10n, effectiveGasPrice: 3n, logs }) as unknown as TransactionReceipt;

  it("reads the amount, fee and commitment from the receipt, and only from the pool's own event", () => {
    expect(readReceipt(receipt(log(SEPOLIA_DEPLOYMENT.poolAddress)), SEPOLIA_DEPLOYMENT.poolAddress)).toEqual({
      succeeded: true,
      block: 7n,
      fee: 30n,
      deposited: { value: 5n, commitment: 42n },
    });
    const back = {
      address: SEPOLIA_DEPLOYMENT.poolAddress,
      topics: encodeEventTopics({ abi, eventName: "Ragequit", args: { ragequitter: ADDRESS, asset: NATIVE } }),
      data: encodeAbiParameters(Array.from({ length: 4 }, () => ({ type: "uint256" })), [5n, 42n, 1n, 2n]),
    };
    expect(readReceipt(receipt(back), SEPOLIA_DEPLOYMENT.poolAddress).returned).toEqual({ value: 5n, commitment: 42n, to: ADDRESS });
    expect(readReceipt(receipt(log(pad("0x1", { size: 20 }))), SEPOLIA_DEPLOYMENT.poolAddress).deposited).toBeUndefined();
  });

  it("tells a node's refusal from a lost or busy connection", () => {
    const answer = (code: number, message: string) =>
      new RpcRequestError({ body: {}, url: "https://rpc.example", error: { code, message } });
    expect(asRefusal(answer(-32000, "insufficient funds for gas"))?.lacksFunds).toBe(true);
    // What the free BNB Chain and Sepolia RPCs answer when an empty address prices a payment (2026-12-21).
    expect(asRefusal(answer(-32003, "EVM error: OutOfFunds"))?.lacksFunds).toBe(true);
    expect(asRefusal(answer(-32000, "nonce too low"))?.lacksFunds).toBe(false);
    expect(asRefusal(answer(-32005, "rate limited"))).toBeUndefined();
    expect(asRefusal(new TimeoutError({ body: {}, url: "https://rpc.example" }))).toBeUndefined();
  });
});
