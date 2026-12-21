import { toHex } from "viem";
import { SelfHostedCircuits } from "../circuits";
import { heldFile } from "../net/sameOrigin";
import { placeLeaves, SnapshotUnreadable } from "../pool/trees";
import {
  COMMITMENT_LEAF_TAG,
  CryptoService,
  EvmAddressFieldConverter,
  EvmContextHashService,
  Groth16Prover,
  MerkleService,
  NoteComputationService,
  NoteStatus,
  PoseidonHashService,
  ProofService,
  WitnessPreparationService,
  type EventSnapshot,
  type Hash,
  type Hex,
  type MerkleProof,
  type NoteData,
  type PendingNote,
  type TransactParams,
  type TransactProof,
} from "../sdk";

export type PoolHistory = Pick<EventSnapshot, "deposits" | "transacts" | "leaves" | "keystoreLeaves">;
export type Roots = { state: bigint; keystore: bigint; approved: bigint };
type Keys = { privateNullifyingKey: Hex; privateRevocableKey: Hex; viewingPublicKey: Hex };

/** What leaves the pool: the amount and the fee together, and where the relayer must send them. */
export type Payout = { total: bigint; params: TransactParams };
export type Proven = { proof: TransactProof; noteData: NoteData[]; nullifier: Hex; change: PendingNote };
export type Ready = { roots: Roots; prove(payout: Payout): Promise<Proven> };

/** The history is older than this note, or does not hold it as we know it. */
export class NoteMissing extends Error {
  override name = "NoteMissing";
}

/** Finds each place in its tree once. Building the trees is slow, and a relayer's price lasts a minute. */
class RememberingTrees extends MerkleService {
  readonly #found = new Map<Hex, Promise<MerkleProof>>();
  override generateMerkleProof(leaves: Hex[], leaf: Hex): Promise<MerkleProof> {
    let proof = this.#found.get(leaf);
    if (!proof) {
      proof = super.generateMerkleProof(leaves, leaf);
      this.#found.set(leaf, proof);
    }
    return proof;
  }
}

/** When the pool recorded the note, in seconds. Looked up here, so nobody is asked about the note. */
function recordedAt({ deposits, transacts }: PoolHistory, commitment: Hash): Hex {
  const wanted = BigInt(commitment);
  const row =
    deposits.find(({ outputCommitment }) => BigInt(outputCommitment) === wanted) ??
    transacts.find(({ outputCommitments }) => outputCommitments.some((output) => BigInt(output) === wanted));
  const at = Date.parse(row?.blockTimestamp ?? "");
  if (Number.isNaN(at)) throw new NoteMissing("The history does not have this note");
  return `0x${Math.floor(at / 1000).toString(16)}`;
}

/**
 * Does everything a withdrawal needs before a price is asked for. It returns the roots, which the
 * caller must compare with the chain's, and the proof itself as a second step. One note goes in,
 * and one comes out: what stays in the pool, which can be nothing.
 */
export async function readyWithdrawal(
  note: PendingNote,
  keys: Keys,
  history: PoolHistory,
  approved: readonly bigint[],
): Promise<Ready> {
  const hashService = await PoseidonHashService.create();
  const crypto = new CryptoService();
  const notes = new NoteComputationService({ hashService, cryptoService: crypto });
  const witnesses = new WitnessPreparationService({
    noteComputationService: notes,
    hashService,
    merkleService: new RememberingTrees({ hashService }),
  });
  const fields = new EvmAddressFieldConverter();
  const owner = fields.toField(note.ownerAddress);
  const tokenId = fields.toTokenIdField(note.tokenId);
  const createdAt = recordedAt(history, note.commitment);
  const stateLeaves = placeLeaves(history.leaves);
  const ourLeaf = BigInt(hashService.hash([COMMITMENT_LEAF_TAG, note.commitment, createdAt]));
  if (!stateLeaves.some((leaf) => BigInt(leaf) === ourLeaf)) throw new NoteMissing("The tree does not have this note");
  const keystoreLeaves = placeLeaves(history.keystoreLeaves);
  // Leaves are compared as text, and the SDK writes every one in full, leading zeros included.
  const aspLeaves = approved.map((label) => toHex(label, { size: 32 }));

  const leftover = (value: bigint): PendingNote => {
    const noteSecret = crypto.generateSecret();
    const noteAddressHash = notes.computeNoteAddressHash(owner, noteSecret);
    const left: Hex = `0x${value.toString(16)}`;
    return {
      noteAddressHash,
      commitment: notes.computeFullCommitment({ noteAddressHash, value: left, tokenId, label: note.label }),
      value: left,
      tokenId: note.tokenId,
      label: note.label,
      status: NoteStatus.PENDING,
      ownerAddress: note.ownerAddress,
      noteSecret,
      isOwned: true,
    };
  };
  const witnessFor = (change: PendingNote, total: bigint, context: Hex) =>
    witnesses.buildTransactWitness({
      // The last two fields are the SDK's own bookkeeping. The proof does not use them.
      inputNotes: [{ ...note, createdAtBlock: createdAt, spentAtBlock: null, txHash: note.commitment }],
      changeNotes: [change],
      recipientNotes: [],
      ownerAddress: owner,
      privateNullifyingKey: keys.privateNullifyingKey,
      privateRevocableKey: keys.privateRevocableKey,
      tokenId,
      amountOut: `0x${total.toString(16)}`,
      tokenIdOut: tokenId,
      context,
      stateLeaves,
      keystoreLeaves,
      aspLeaves,
    });

  // A trial run that withdraws everything. It finds the roots, and fills the remembered trees.
  const trial = await witnessFor(leftover(0n), BigInt(note.value), "0x1").catch((error: unknown) => {
    throw new NoteMissing("Our key, or the approval, is not on these lists", { cause: error });
  });

  return {
    roots: {
      state: BigInt(trial.stateRoot),
      keystore: BigInt(trial.keystoreRoot),
      approved: BigInt(trial.associationSetRoot),
    },
    async prove({ total, params }) {
      const left = BigInt(note.value) - total;
      if (total <= 0n || left < 0n) throw new RangeError("More than the note holds");
      const change = leftover(left);
      const { noteSecret, value, label } = change;
      const noteData = [notes.generateNoteData({ noteSecret, value, tokenId, label }, keys.viewingPublicKey)];
      const context = new EvmContextHashService().computeTransactContext(params, noteData);
      // Checked here, not inside the SDK, which would hide why the file was refused.
      await Promise.all(["transact_1x1.wasm", "groth16_pkey.zkey"].map((file) => heldFile(`/circuits/transact_1x1/${file}`)));
      const proofs = new ProofService({
        // Only files the page already downloaded: a fetch now would time the withdrawal for this site.
        circuitArtifacts: new SelfHostedCircuits(heldFile),
        groth16Prover: new Groth16Prover(),
      });
      const proof = await proofs.proveTransact(await witnessFor(change, total, context), 1, 1);
      const [nullifier, output] = proof.publicSignals;
      if (nullifier === undefined || output === undefined || BigInt(output) !== BigInt(change.commitment)) {
        throw new SnapshotUnreadable("The proof is not for this withdrawal");
      }
      return { proof, noteData, nullifier: `0x${BigInt(nullifier).toString(16)}`, change };
    },
  };
}
