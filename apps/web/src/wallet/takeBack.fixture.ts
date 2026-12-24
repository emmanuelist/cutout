import { keccak256, toBytes, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  COMMITMENT_LEAF_TAG,
  CryptoService,
  EvmAddressFieldConverter,
  NoteComputationService,
  NoteStatus,
  PoseidonHashService,
  type EventSnapshot,
  type PendingNote,
} from "../sdk";
import { NATIVE } from "./networks";
import type { PoolHistory } from "./withdraw";

/** Test only: a deposit made of fresh random secrets, and a registry of five keys with ours in it. */
export async function depositAndKeys() {
  const cryptoService = new CryptoService();
  const hashService = await PoseidonHashService.create();
  const notes = new NoteComputationService({ hashService, cryptoService });
  const fields = new EvmAddressFieldConverter();
  const ownerAddress = privateKeyToAccount(generatePrivateKey()).address;
  const owner = fields.toField(ownerAddress);
  const tokenId = fields.toTokenIdField(NATIVE);
  const keys = {
    privateNullifyingKey: cryptoService.generateSecret(),
    privateRevocableKey: cryptoService.generateSecret(),
  };
  const [noteSecret, depositSecret] = [cryptoService.generateSecret(), cryptoService.generateSecret()];
  const value = toHex(1_000_000_000_000_000n);
  const noteAddressHash = notes.computeNoteAddressHash(owner, noteSecret);
  const label = notes.computeLabel(notes.computePrecommitment(noteAddressHash, tokenId, value), depositSecret);
  const note: PendingNote = {
    noteAddressHash,
    commitment: notes.computeFullCommitment({ noteAddressHash, tokenId, value, label }),
    value,
    tokenId: NATIVE,
    label,
    status: NoteStatus.PENDING,
    ownerAddress,
    noteSecret,
    isOwned: true,
    depositSecret,
  };
  // The leaf as Keystore.sol makes it: Poseidon(account, hash of the nullifying key, auth digest).
  const ours = hashService.hash([
    owner,
    hashService.hash([keys.privateNullifyingKey]),
    notes.computeAuthDigest(keys.privateRevocableKey),
  ]);
  const row = (leaf: string, index: number) =>
    ({ leaf, leafIndex: toHex(index) }) as unknown as EventSnapshot["keystoreLeaves"][number];
  const rows = [toHex(11n), toHex(12n), ours, toHex(14n), toHex(15n)].map(row);
  // The same deposit as the pool recorded it, among others, and as 0xbow approved it.
  const mined = 1_790_000_000;
  const history = {
    deposits: [{ outputCommitment: note.commitment, blockTimestamp: new Date(mined * 1000).toISOString() }],
    transacts: [],
    ragequits: [],
    leaves: [toHex(21n), toHex(22n), hashService.hash([COMMITMENT_LEAF_TAG, note.commitment, toHex(mined)])].map(row),
    keystoreLeaves: rows,
  } as unknown as PoolHistory;
  const approved = [31n, 32n, 33n, BigInt(notes.computeLabelHash(label))];
  const viewing = cryptoService.deriveKeysFromSignature({
    signature: await privateKeyToAccount(generatePrivateKey()).signMessage({ message: "test" }),
    signerAddress: ownerAddress,
    revocableKeyIndex: "0x0",
    addressHash: keccak256(toBytes(ownerAddress)),
  });
  return { note, keys, rows, history, approved, viewingPublicKey: viewing.viewingPublicKey };
}
