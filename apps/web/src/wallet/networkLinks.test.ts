import { decodeEventLog, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { published, publishedInHistory, poolNotes } from "./networkLinks";
import type { History } from "./recovery";

// One private payment by somebody else, as Sepolia's pool logged it (block 12,396,393). Public data.
const TX: Hex = "0x05514609cddd4c9b52872e4fa105d5b687e841ba4ef1671f13f7da1e97028942";
const NOTE = {
  topics: ["0xf91eecda0527fb78e7a77f32ebf4f2b99a7ee58727e00050d9c1e9a6c7f10741", "0x5490c7a5c7c32ee3c07838ed85a9d92e57006232219978537c9e443589dc6b9f"] as [Hex, Hex],
  data: "0x000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000c4f753351905b28d59ba052c3dafd7f8b75d0f8e1c201787d5c0a2df0acf2fd15d854bd0f85966b1edbdeb3ca414530edc5376d829e515991df06924a1b0a870baebe87d0df70e380514e22c45113b51a1bb3c5676bf98ff4254585bfe82ae525a7cecf17a9a93f36b0b319b3d36f54197e88dc33a8a41e35243529299eb05c32f6b451f29360893ddf8e7ef9234c7a44b09d30c1f5c1a9634df924cbe8c8646692eadec116eac987528f098860a6538129c6eef4021b29fff228790a47a4c0946a97fadd600000000000000000000000000000000000000000000000000000000" as Hex,
};
const TRANSACTED = {
  topics: ["0x10763cc44bf9290f53ec1afd9f70684d93fe62b7d1956d9a18410ae38da9d048", "0x0000000000000000000000001c7d4b196cb0c7b01d743fbc6116a902379c7238", "0x00000000000000000000000087a5bfbad7ca6b1ff3d9e631877b5930f17c24b0"] as [Hex, Hex, Hex],
  data: "0x000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000001d8a8000000000000000000000000000000000000000000000000000000000000000108d9c7e663897bf384aa12f77dbba83e8bd0e52885eb45b2c0cd35a6983d319900000000000000000000000000000000000000000000000000000000000000010162b9c57803038d03968c073ed8f9ee8f5a78e8a810217e25b208043f0db983" as Hex,
};
const COMMITMENT = BigInt("0x08d9c7e663897bf384aa12f77dbba83e8bd0e52885eb45b2c0cd35a6983d3199");
const at = { transactionHash: TX, blockNumber: 12396393n };

describe("reading the pool's own log for payments", () => {
  const note = { ...at, ...decodeEventLog({ abi: poolNotes, ...NOTE }) };
  const transacted = { ...at, ...decodeEventLog({ abi: poolNotes, ...TRANSACTED }) };

  it("takes each note's text apart, and lists which notes the pool recorded where", () => {
    const { events, recorded } = published([note, transacted]);
    expect(events).toEqual([
      { blockNumber: "0xbd2769", txHash: TX, hint: NOTE.topics[1], ephemeralPubKey: `0x${NOTE.data.slice(130, 194)}`, encryptedPayload: `0x${NOTE.data.slice(194, 130 + 196 * 2)}` },
    ]);
    expect([...recorded]).toEqual([[COMMITMENT, { hash: TX, block: "0xbd2769" }]]);
  });

  it("skips a note too short to hold anything, which anyone could publish", () => {
    expect(published([{ ...note, args: { hint: "0x01", data: "0x1234" } } as typeof note, transacted]).events).toEqual([]);
  });

  it("reads the same from 0xbow's history, leaving out rows it could not fill in", () => {
    const row = { txHash: TX, blockNumber: "0xbd2769", outputCommitments: ["0x08d9c7e663897bf384aa12f77dbba83e8bd0e52885eb45b2c0cd35a6983d3199"] };
    const history = { deposits: [], ragequits: [], snapshotBlockNumber: "0x1", transacts: [row, { ...row, txHash: null, outputCommitments: ["0x05"] }] } as unknown as History;
    expect([...publishedInHistory([], history).recorded]).toEqual([[COMMITMENT, { hash: TX, block: "0xbd2769" }]]);
  });
});
