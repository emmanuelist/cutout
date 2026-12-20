import { MerkleService, PoseidonHashService, type EventSnapshot, type Hash } from "../sdk";

/** The snapshot is incomplete, malformed or for another chain, so it cannot be used. */
export class SnapshotUnreadable extends Error {
  override name = "SnapshotUnreadable";
}

export type Trees = { state: Tree; keystore: Tree };
export type Tree = { leaves: Hash[]; root: Hash };

/**
 * Rebuilds both trees from the snapshot's leaves. The roots are computed here, never copied from
 * the snapshot: if one leaf were changed, missing or out of place, the contracts would not know
 * the root we get.
 */
export async function buildTrees(snapshot: EventSnapshot, chainId: number): Promise<Trees> {
  if (BigInt(snapshot.chainId) !== BigInt(chainId)) {
    throw new SnapshotUnreadable(`Snapshot is for chain ${BigInt(snapshot.chainId).toString()}`);
  }
  if (snapshot.drops?.leaves || snapshot.drops?.keystoreLeaves) {
    throw new SnapshotUnreadable("Snapshot has malformed leaves");
  }
  const merkle = new MerkleService({ hashService: await PoseidonHashService.create() });
  const build = async (rows: EventSnapshot["leaves"]): Promise<Tree> => {
    const leaves = placeLeaves(rows);
    return { leaves, root: await merkle.computeRoot(leaves) };
  };
  return { state: await build(snapshot.leaves), keystore: await build(snapshot.keystoreLeaves) };
}

export function placeLeaves(rows: EventSnapshot["leaves"]): Hash[] {
  const byIndex = new Map<number, Hash>();
  for (const { leaf, leafIndex } of rows) {
    if (leaf === null || leafIndex === null) throw new SnapshotUnreadable("A leaf has no value or place");
    // A later row for the same place is an update (a keystore key can be replaced).
    byIndex.set(Number(leafIndex), leaf);
  }
  if (byIndex.size === 0) throw new SnapshotUnreadable("Snapshot has no leaves");
  return Array.from({ length: byIndex.size }, (_, index) => {
    const leaf = byIndex.get(index);
    if (leaf === undefined) throw new SnapshotUnreadable(`Leaf ${String(index)} is missing`);
    return leaf;
  });
}
