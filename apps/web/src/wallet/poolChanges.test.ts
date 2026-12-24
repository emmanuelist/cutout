import { decodeEventLog, type Hex } from "viem";
import { expect, it } from "vitest";
import { HttpASPDataProvider, type EventSnapshot, type IHTTPClient } from "../sdk";
import { SEPOLIA } from "./networks";
import { poolChanges, withChanges, type Change } from "./poolChanges";
import real from "./poolChanges.fixture.json";

const { poolAddress, keystoreAddress, entrypointAddress } = SEPOLIA.deployment;
const logs = real.logs.map((log) => ({
  address: log.address as Hex,
  blockNumber: BigInt(log.blockNumber),
  blockTimestamp: BigInt(log.blockTimestamp),
  logIndex: Number(log.logIndex),
  transactionHash: log.transactionHash as Hex,
  ...decodeEventLog({ abi: poolChanges, data: log.data as Hex, topics: log.topics as [Hex, ...Hex[]] }),
})) as Change[];
const HEAD = { number: 12_405_343n, timestamp: 1_798_146_000n };
const start = { chainId: "0xaa36a7", snapshotBlockNumber: "0xbd4a33", deposits: [], transacts: [], ragequits: [], leaves: [], keystoreLeaves: [] } as unknown as EventSnapshot;

/** The same blocks, as 0xbow published them and the SDK reads them. */
const published = () => {
  const http = { get: () => Promise.resolve(structuredClone(real.snapshot)) } as unknown as IHTTPClient;
  return new HttpASPDataProvider({ aspUrl: SEPOLIA.aspUrl, chainId: SEPOLIA.id, entrypointAddress, httpClient: http }).getEventSnapshot();
};

it("makes from the chain's own events exactly the rows 0xbow published for the same blocks", async () => {
  const theirs = await published();
  const ours = withChanges(start, logs, HEAD, { poolAddress, keystoreAddress });
  for (const part of ["deposits", "transacts", "ragequits", "leaves", "keystoreLeaves"] as const) {
    expect(theirs[part].length).toBeGreaterThan(0);
    // The pool's own event does not say who deposited or the fee, and nothing here reads either.
    expect(ours[part]).toEqual(theirs[part].map((row) => ("fee" in row ? { ...row, fee: null, depositAddress: null, logIndex: null } : row)));
  }
  expect(BigInt(ours.snapshotBlockNumber)).toBe(HEAD.number);
  expect(ours.generatedAt).toBe("2026-12-24T21:00:00.000Z");
});

it("puts the events in the chain's order, whatever order they came in", () => {
  const { poolAddress: pool, keystoreAddress: keys } = { poolAddress, keystoreAddress };
  const inOrder = withChanges(start, logs, HEAD, { poolAddress: pool, keystoreAddress: keys });
  expect(withChanges(start, [...logs].reverse(), HEAD, { poolAddress: pool, keystoreAddress: keys })).toEqual(inOrder);
});

it("refuses an event that does not say when it happened, because a note's place in the tree depends on it", () => {
  const [first, ...rest] = logs;
  expect(() => withChanges(start, [{ ...first, blockTimestamp: undefined } as Change, ...rest], HEAD, { poolAddress, keystoreAddress })).toThrow();
});
