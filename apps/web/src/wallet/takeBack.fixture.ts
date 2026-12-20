import { toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  CryptoService,
  EvmAddressFieldConverter,
  NoteComputationService,
  NoteStatus,
  PoseidonHashService,
  type EventSnapshot,
  type PendingNote,
} from "../sdk";
import { NATIVE } from "./sepolia";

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
  return { note, keys, rows: [toHex(11n), toHex(12n), ours, toHex(14n), toHex(15n)].map(row) };
}
