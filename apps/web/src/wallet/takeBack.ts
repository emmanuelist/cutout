import { SelfHostedCircuits } from "../circuits";
import { ownFile } from "../net/sameOrigin";
import { placeLeaves } from "../pool/trees";
import {
  CryptoService,
  EvmAddressFieldConverter,
  Groth16Prover,
  MerkleService,
  NoteComputationService,
  PoseidonHashService,
  ProofService,
  WitnessPreparationService,
  type EventSnapshot,
  type EVMProof,
  type Hash,
  type Hex,
  type PendingNote,
} from "../sdk";

type KeyRows = EventSnapshot["keystoreLeaves"];

/** Every pool key ever registered. The proof shows that ours is one of them. */
export type KeyList = {
  /** The copy kept on this device, if there is one. */
  saved(): Promise<KeyRows | undefined>;
  /** That copy brought up to now, where it can be done without downloading it all. */
  refreshed(): Promise<KeyRows | undefined>;
  download(): Promise<KeyRows>;
  /** Asks the key registry itself whether it knows this root. */
  isKnownRoot(root: bigint): Promise<boolean>;
};

/** No list we could get both contains our key and has a root the registry knows. */
export class KeysUnconfirmed extends Error {
  override name = "KeysUnconfirmed";
}

type Keys = { privateNullifyingKey: Hex; privateRevocableKey: Hex };

/**
 * Gets ready to prove that a deposit is ours, so the pool pays it back to the address that made
 * it. Needs no approval: this is the SDK's own ragequit, except that the key list is checked
 * onchain first. Returns the proof itself as a second step, because only that one is heavy work.
 */
export async function readyTakeBack(
  note: PendingNote,
  depositHash: Hash,
  keys: Keys,
  list: KeyList,
): Promise<() => Promise<EVMProof>> {
  const hashService = await PoseidonHashService.create();
  const witnesses = new WitnessPreparationService({
    noteComputationService: new NoteComputationService({ hashService, cryptoService: new CryptoService() }),
    hashService,
    merkleService: new MerkleService({ hashService }),
  });
  const fields = new EvmAddressFieldConverter();
  const witnessFrom = async (rows: KeyRows) => {
    try {
      const { witness } = await witnesses.buildRagequitWitness({
        // The last three fields are the SDK's own bookkeeping. The proof does not use them.
        note: { ...note, createdAtBlock: "0x0", spentAtBlock: null, txHash: depositHash },
        ownerAddress: fields.toField(note.ownerAddress),
        tokenId: fields.toTokenIdField(note.tokenId),
        label: note.label,
        ...keys,
        keystoreLeaves: placeLeaves(rows),
      });
      return witness;
    } catch {
      return undefined; // The list is incomplete, or is older than our key.
    }
  };

  for (const source of [() => list.saved().catch(() => undefined), () => list.refreshed().catch(() => undefined), () => list.download()]) {
    const rows = await source();
    const witness = rows && (await witnessFrom(rows));
    if (!witness || !(await list.isKnownRoot(BigInt(witness.keystoreRoot)))) continue;
    return async () => {
      const proofs = new ProofService({
        circuitArtifacts: new SelfHostedCircuits(ownFile),
        groth16Prover: new Groth16Prover(),
      });
      return proofs.formatForChain(await proofs.proveRagequit(witness));
    };
  }
  throw new KeysUnconfirmed();
}
