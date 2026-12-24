import { isAddressEqual, parseAbi, toHex, type Address, type GetLogsReturnType } from "viem";
import type { EventSnapshot } from "../sdk";
import type { Network } from "./networks";

// As in the pool's IPoolVault.sol. The SDK has them but does not export them.
export const poolEvents = parseAbi([
  "event Deposited(uint256 outputCommitment, address indexed asset, uint256 depositedValue, address indexed caller)",
  "event Ragequit(address indexed ragequitter, address indexed asset, uint256 value, uint256 commitment, uint256 nullifierHash, uint256 label)",
]);

/** Everything that changes the pool or the key registry, as in IPoolVault.sol and ITreeUpdates.sol. */
export const poolChanges = [
  ...poolEvents,
  ...parseAbi([
    "event Transacted(uint256[] outputCommitments, uint256[] nullifierHashes, address indexed asset, uint256 withdrawnValue, address indexed caller)",
    "event LeavesInserted(uint256[] _newLeaves, uint256 _root, uint256 _startIndex)",
    "event LeafInserted(uint256 _newLeaf, uint256 _root, uint256 _leafIndex)",
    "event LeafUpdated(uint256 _newLeaf, uint256 _root, uint256 _leafIndex)",
  ]),
] as const;

export type Change = GetLogsReturnType<undefined, typeof poolChanges, true, bigint, bigint>[number];
type Head = { number: bigint; timestamp: bigint };

// As the SDK writes 0xbow's numbers: leaves are compared as text, so every one is written in full.
const full = (value: bigint) => toHex(value, { size: 32 });
const at = (seconds: bigint) => new Date(Number(seconds) * 1000).toISOString();

/** The same history, carried on to `head` with the chain's own events, in the rows 0xbow would have published. */
export function withChanges(
  history: EventSnapshot,
  changes: readonly Change[],
  head: Head,
  { poolAddress, keystoreAddress }: Pick<Network["deployment"], "poolAddress" | "keystoreAddress">,
): EventSnapshot {
  const deposits = [...history.deposits], transacts = [...history.transacts], ragequits = [...history.ragequits];
  const trees = { leaves: [...history.leaves], keystoreLeaves: [...history.keystoreLeaves] };
  const treeOf = (address: Address) => {
    if (isAddressEqual(address, poolAddress)) return trees.leaves;
    if (isAddressEqual(address, keystoreAddress)) return trees.keystoreLeaves;
    throw new Error("An event from another contract");
  };
  const inOrder = [...changes].sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex);
  for (const { address, blockNumber: block, blockTimestamp: time, logIndex, transactionHash: txHash, ...change } of inOrder) {
    // The free servers send it; the standard does not make them. A note's leaf is made from it.
    if (time === undefined) throw new Error("The event does not say when it happened");
    const when = { blockNumber: full(block), blockTimestamp: at(time) };
    const where = { txHash, logIndex, ...when };
    switch (change.eventName) {
      case "Deposited": {
        // The caller here is 0xbow's entry contract. Who deposited is in that contract's own event, and nothing here needs it.
        const { outputCommitment, asset, depositedValue } = change.args;
        deposits.push({ ...where, logIndex: null, depositAddress: null, outputCommitment: full(outputCommitment), depositedValue: full(depositedValue), fee: null, asset: lower(asset) });
        break;
      }
      case "Transacted": {
        const { outputCommitments, nullifierHashes, asset, withdrawnValue, caller } = change.args;
        transacts.push({
          ...where,
          outputCommitments: outputCommitments.map(full),
          nullifierHashes: nullifierHashes.map(full),
          caller: lower(caller),
          withdrawnValue: full(withdrawnValue),
          encryptedPayload: null,
          asset: lower(asset),
        });
        break;
      }
      case "Ragequit": {
        const { ragequitter, asset, value, commitment, nullifierHash, label } = change.args;
        ragequits.push({
          ...where,
          ragequitter: lower(ragequitter),
          withdrawnValue: full(value),
          commitment: full(commitment),
          nullifierHash: full(nullifierHash),
          label: full(label),
          asset: lower(asset),
        });
        break;
      }
      case "LeavesInserted": {
        const { _newLeaves, _root, _startIndex } = change.args;
        treeOf(address).push(
          ..._newLeaves.map((leaf, index) => ({ leaf: full(leaf), leafIndex: full(_startIndex + BigInt(index)), root: full(_root), ...when, eventType: "inserted" })),
        );
        break;
      }
      case "LeafInserted":
      case "LeafUpdated": {
        const { _newLeaf, _root, _leafIndex } = change.args;
        const eventType = change.eventName === "LeafInserted" ? "leaf_inserted" : "leaf_updated";
        treeOf(address).push({ leaf: full(_newLeaf), leafIndex: full(_leafIndex), root: full(_root), ...when, eventType });
      }
    }
  }
  return { ...history, deposits, transacts, ragequits, ...trees, snapshotBlockNumber: full(head.number), generatedAt: at(head.timestamp) };
}

const lower = (address: Address) => address.toLowerCase() as Address;
