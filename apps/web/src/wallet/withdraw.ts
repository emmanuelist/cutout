import { toHex, zeroAddress, zeroHash } from "viem";
import { SelfHostedCircuits } from "../circuits";
import { heldFile } from "../net/sameOrigin";
import { placeLeaves, SnapshotUnreadable } from "../pool/trees";
import type { PaymentLink } from "./paymentLink";
import { AlreadyPaid, AlreadySpent, Unregistered } from "./withdrawals";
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

export type PoolHistory = Pick<EventSnapshot, "deposits" | "transacts" | "ragequits" | "leaves" | "keystoreLeaves">;
export type Roots = { state: bigint; keystore: bigint; approved: bigint };
type Keys = { privateNullifyingKey: Hex; privateRevocableKey: Hex; viewingPublicKey: Hex };

/** What another wallet's link asks for (paymentLink.ts). It stays in the pool, as a note only that wallet can open. */
export type Payment = Pick<PaymentLink, "amount" | "paymentId" | "noteAddressHash" | "paymentPubKey">;
/** What leaves the pool, and where the relayer must send it. When a link is paid, that is only the fee. */
export type Payout = { total: bigint; params: TransactParams; pays?: Payment };
export type Proven = {
  proof: TransactProof;
  noteData: NoteData[];
  nullifier: Hex;
  change: PendingNote;
  /** The commitment of the note that paid the link. */
  paid?: Hex;
};
export type Ready = {
  roots: Roots;
  /** The pool has never seen this wallet's key, so the relayer must register it in the same transaction. */
  registers: boolean;
  prove(payout: Payout): Promise<Proven>;
};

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
 * Does everything a withdrawal or a payment needs before a price is asked for. It returns the roots,
 * which the caller must compare with the chain's, and the proof itself as a second step. One note goes
 * in. What stays ours comes out as another, which can hold nothing; a payment is a second one.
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
  const trees = new RememberingTrees({ hashService });
  const witnesses = new WitnessPreparationService({
    noteComputationService: notes,
    hashService,
    merkleService: trees,
  });
  const fields = new EvmAddressFieldConverter();
  const owner = fields.toField(note.ownerAddress);
  const tokenId = fields.toTokenIdField(note.tokenId);
  const createdAt = recordedAt(history, note.commitment);
  // Another device with the same recovery phrase can have spent it. Only our own key gives this number.
  const nullifier = BigInt(notes.computeNullifier(keys.privateNullifyingKey, note.commitment));
  if (
    history.transacts.some(({ nullifierHashes }) => nullifierHashes.some((one) => BigInt(one) === nullifier)) ||
    history.ragequits.some(({ commitment }) => BigInt(commitment) === BigInt(note.commitment))
  ) {
    throw new AlreadySpent();
  }
  const stateLeaves = placeLeaves(history.leaves);
  const ourLeaf = BigInt(hashService.hash([COMMITMENT_LEAF_TAG, note.commitment, createdAt]));
  if (!stateLeaves.some((leaf) => BigInt(leaf) === ourLeaf)) throw new NoteMissing("The tree does not have this note");
  const keystoreLeaves = placeLeaves(history.keystoreLeaves);
  // As Keystore.sol makes it: Poseidon(account, hash of the nullifying key, auth digest).
  const ourKey = BigInt(
    hashService.hash([owner, hashService.hash([keys.privateNullifyingKey]), notes.computeAuthDigest(keys.privateRevocableKey)]),
  );
  const registers = !keystoreLeaves.some((leaf) => BigInt(leaf) === ourKey);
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
  /** The note a link asked for. Its secret stays with the link's maker, so nobody here can spend it. */
  const noteFor = ({ amount, noteAddressHash }: Payment): PendingNote => {
    const value: Hex = `0x${amount.toString(16)}`;
    return {
      noteAddressHash,
      commitment: notes.computeFullCommitment({ noteAddressHash, value, tokenId, label: note.label }),
      value,
      tokenId: note.tokenId,
      label: note.label,
      status: NoteStatus.PENDING,
      ownerAddress: zeroAddress,
      noteSecret: zeroHash,
      isOwned: false,
    };
  };
  const witnessFor = (change: PendingNote, total: bigint, context: Hex, paid: PendingNote[] = []) =>
    witnesses.buildTransactWitness({
      // The last two fields are the SDK's own bookkeeping. The proof does not use them.
      inputNotes: [{ ...note, createdAtBlock: createdAt, spentAtBlock: null, txHash: note.commitment }],
      changeNotes: [change],
      recipientNotes: paid,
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
      pendingKeystoreRegistration: registers,
    });

  // A trial run that withdraws everything. It finds the roots, and fills the remembered trees.
  const trial = await witnessFor(leftover(0n), BigInt(note.value), "0x1").catch((error: unknown) => {
    throw new NoteMissing("Our key, or the approval, is not on these lists", { cause: error });
  });

  return {
    roots: {
      state: BigInt(trial.stateRoot),
      // With our key still to come, the proof is made for the root that follows. The chain can only confirm the one there now.
      keystore: BigInt(registers ? await trees.computeRoot(keystoreLeaves) : trial.keystoreRoot),
      approved: BigInt(trial.associationSetRoot),
    },
    registers,
    async prove({ total, params, pays }) {
      const left = BigInt(note.value) - total - (pays?.amount ?? 0n);
      if (total <= 0n || left < 0n || pays?.amount === 0n) throw new RangeError("More than the note holds");
      if (pays && registers) throw new Unregistered();
      const paid = pays && noteFor(pays);
      if (paid && history.transacts.some(({ outputCommitments }) => outputCommitments.some((one) => BigInt(one) === BigInt(paid.commitment)))) {
        throw new AlreadyPaid();
      }
      const change = leftover(left);
      const { noteSecret, value, label } = change;
      const noteData = [notes.generateNoteData({ noteSecret, value, tokenId, label }, keys.viewingPublicKey)];
      if (paid) {
        const { noteAddressHash } = paid;
        // The hint lets the link's maker pick this note out of the pool's public list.
        const hint = hashService.hash([pays.paymentId]);
        noteData.push(notes.generatePaymentRequestNoteData({ noteAddressHash, value: paid.value, tokenId, label }, pays.paymentPubKey, hint));
      }
      const context = new EvmContextHashService().computeTransactContext(params, noteData);
      const outputs = paid ? 2 : 1;
      const circuit = `transact_1x${String(outputs)}`;
      // Checked here, not inside the SDK, which would hide why the file was refused.
      await Promise.all([`${circuit}.wasm`, "groth16_pkey.zkey"].map((file) => heldFile(`/circuits/${circuit}/${file}`)));
      const proofs = new ProofService({
        // Only files the page already downloaded: a fetch now would time the withdrawal for this site.
        circuitArtifacts: new SelfHostedCircuits(heldFile),
        groth16Prover: new Groth16Prover(),
      });
      const proof = await proofs.proveTransact(await witnessFor(change, total, context, paid && [paid]), 1, outputs);
      const [nullifier, ...rest] = proof.publicSignals;
      const made = [change, ...(paid ? [paid] : [])];
      if (nullifier === undefined || !made.every(({ commitment }, index) => BigInt(rest[index] ?? 0) === BigInt(commitment))) {
        throw new SnapshotUnreadable("The proof is not for this withdrawal");
      }
      return { proof, noteData, nullifier: `0x${BigInt(nullifier).toString(16)}`, change, ...(paid && { paid: paid.commitment }) };
    },
  };
}
