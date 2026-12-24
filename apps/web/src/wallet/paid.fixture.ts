import { CryptoService, EvmAddressFieldConverter, NoteComputationService, PoseidonHashService, type Hex, type NoteEvent } from "../sdk";
import type { Published } from "./links";
import { NATIVE } from "./networks";
import type { PaymentLink } from "./paymentLink";

/** The label of the deposit that the payer paid from. */
export const LABEL: Hex = `0x${"12".repeat(32)}`;
export const TX: Hex = `0x${"ab".repeat(32)}`;

/** For tests: what a payer publishes with the real SDK, and the note the pool recorded for it. */
export async function payer() {
  const hashService = await PoseidonHashService.create();
  const notes = new NoteComputationService({ hashService, cryptoService: new CryptoService() });
  const tokenId = new EvmAddressFieldConverter().toTokenIdField(NATIVE);
  const hex = (n: bigint): Hex => `0x${n.toString(16)}`;
  /** `claims` lets what was written differ from what was recorded, as a cheat's would. */
  return (link: PaymentLink, change: { value?: bigint; claims?: bigint } = {}): Published => {
    const { value = link.amount } = change;
    const { claims = value } = change;
    const { noteAddressHash } = link;
    const tag = hashService.hash([link.paymentId]);
    const { hint, data } = notes.generatePaymentRequestNoteData({ noteAddressHash, value: hex(claims), tokenId, label: LABEL }, link.paymentPubKey, tag);
    const event: NoteEvent = { blockNumber: "0x64", txHash: TX, hint, ephemeralPubKey: `0x${data.slice(2, 66)}`, encryptedPayload: `0x${data.slice(66)}` };
    const commitment = notes.computeFullCommitment({ noteAddressHash, value: hex(value), tokenId, label: LABEL });
    return { events: [event], recorded: new Map([[BigInt(commitment), { hash: TX, block: "0x64" }]]) };
  };
}
