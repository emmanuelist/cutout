import { concat, keccak256, numberToHex, stringToBytes, stringToHex, type Hex } from "viem";
import type { HDAccount } from "viem/accounts";
import {
  CryptoService,
  EvmAddressFieldConverter,
  EvmNoteDiscoveryService,
  NoteComputationService,
  NoteStatus,
  PoseidonHashService,
  type NoteEvent,
  type PaymentRequestRecord,
  type PendingNote,
} from "../sdk";
import { coinOf } from "./coins";
import { InvalidPhrase, protocolKeysOf } from "./keys";
import { NATIVE, type Network } from "./networks";
import { FIELD, type PaymentLink } from "./paymentLink";

const DAY_MS = 86_400_000;
/** 2026-12-20, before the first link was ever made. Links are numbered from here. */
export const FIRST_DAY = 20_807;
export const PER_DAY = 64;
export const dayOf = (now: number) => Math.floor(now / DAY_MS);

/**
 * A number for a new link. Each day has its own, so a wallet restored from its phrase does not repeat
 * a link it no longer remembers, and a search has few enough to try them all. Undefined when today's are used up.
 */
export function unusedIndex(taken: readonly number[], now = Date.now()): number | undefined {
  const first = Math.max(0, dayOf(now) - FIRST_DAY) * PER_DAY;
  const free = Array.from({ length: PER_DAY }, (_, n) => first + n).filter((index) => !taken.includes(index));
  const [random = 0] = crypto.getRandomValues(new Uint32Array(1));
  return free[random % free.length];
}

type Parts = Pick<PaymentLink, "paymentId" | "noteAddressHash" | "paymentPubKey"> & { noteSecret: Hex; paymentPrivKey: Hex };

export type LinkSecrets = {
  owner: Hex;
  /** The link with this number, always the same for one phrase and network. */
  at(index: number): Parts;
  /** The hash of a payment id, which the pool publishes beside the payment. */
  tagOf(index: number): Hex;
  /** The numbers of every link of ours that these events pay, up to today, without any saved record. */
  used(events: readonly NoteEvent[], now?: number): number[];
  /** Whether this phrase made the link with this payment id. */
  made(paymentId: Hex, now?: number): boolean;
  scan(events: NoteEvent[], records: PaymentRequestRecord[]): ReturnType<EvmNoteDiscoveryService["scanPaymentRequests"]>;
};

/**
 * Makes links from the recovery phrase, so the phrase alone can find what was paid to them. A link's
 * secret never travels, not even encrypted, so a random one would be lost with the device.
 */
export async function linkSecrets(account: HDAccount, chainId: number): Promise<LinkSecrets> {
  const { privateKey } = account.getHdKey();
  if (!privateKey) throw new InvalidPhrase();
  const seed = keccak256(concat([privateKey, stringToBytes("cutout payment links v1")]));
  const [hashService, { viewingPrivateKey }] = await Promise.all([PoseidonHashService.create(), protocolKeysOf(account)]);
  const cryptoService = new CryptoService();
  const notes = new NoteComputationService({ hashService, cryptoService });
  const fields = new EvmAddressFieldConverter();
  const scanner = new EvmNoteDiscoveryService({ cryptoService, hashService, noteComputationService: notes, addressFieldConverter: fields });
  const owner = fields.toField(account.address);

  // 64 bytes before the division, so that the result is as good as evenly spread over the field.
  const derive = (what: string, index: number): Hex => {
    const half = (n: number) =>
      keccak256(concat([seed, numberToHex(chainId, { size: 4 }), numberToHex(index, { size: 4 }), numberToHex(n, { size: 1 }), stringToHex(what)]));
    return numberToHex(BigInt(half(0) + half(1).slice(2)) % FIELD, { size: 32 });
  };
  const tagOf = (index: number) => hashService.hash([derive("payment id", index)]);
  // A day more than today, for a device whose clock was ahead.
  const upTo = (now: number) => Array.from({ length: (Math.max(0, dayOf(now) - FIRST_DAY) + 2) * PER_DAY }, (_, index) => index);

  return {
    owner: account.address,
    tagOf,
    at(index) {
      const paymentId = derive("payment id", index);
      const noteSecret = derive("note secret", index);
      const { privateKey: paymentPrivKey, publicKey: paymentPubKey } = cryptoService.derivePaymentRequestKeyPair(viewingPrivateKey, owner, paymentId);
      return { paymentId, noteSecret, noteAddressHash: notes.computeNoteAddressHash(owner, noteSecret), paymentPubKey, paymentPrivKey };
    },
    used(events, now = Date.now()) {
      const hints = new Set(events.map(({ hint }) => BigInt(hint)));
      return upTo(now).filter((index) => hints.has(BigInt(tagOf(index))));
    },
    made: (paymentId, now = Date.now()) => upTo(now).some((index) => BigInt(derive("payment id", index)) === BigInt(paymentId)),
    scan: (events, records) => scanner.scanPaymentRequests(events, records),
  };
}

export type Payment = { index: number; note: PendingNote; txHash: Hex; blockNumber: Hex };

/**
 * Opens what was paid to these links of ours, in any coin this app knows. Whether the pool really holds it
 * is for the caller to check.
 */
export function openPayments(events: readonly NoteEvent[], secrets: LinkSecrets, indexes: readonly number[], network: Pick<Network, "coins">): Payment[] {
  const byTag = new Map(indexes.map((index) => [BigInt(secrets.tagOf(index)), index]));
  return events.flatMap((event): Payment[] => {
    const index = byTag.get(BigInt(event.hint));
    if (index === undefined) return [];
    const { paymentId, noteAddressHash, noteSecret, paymentPubKey, paymentPrivKey } = secrets.at(index);
    const tag = event.hint;
    const record: PaymentRequestRecord = {
      paymentId,
      noteAddressHashes: [noteAddressHash],
      noteSecretsMap: new Map([[noteAddressHash, noteSecret]]),
      // The SDK opens a payment without looking at these two.
      amount: "0x0",
      tokenId: NATIVE,
      tag,
      paymentPubKey,
      paymentPrivKey,
      recipientAddress: secrets.owner,
      status: "OPEN",
      createdAt: "0x0",
      fulfilledByCommitments: [],
      consumedSlots: [],
    };
    return secrets.scan([event], [record]).flatMap((one): Payment[] => {
      const coin = coinOf(network, one.tokenId);
      if (!coin || BigInt(one.value) === 0n) return [];
      return [
        {
          index,
          txHash: one.txHash,
          blockNumber: one.blockNumber,
          note: {
            noteAddressHash,
            commitment: one.commitment,
            value: numberToHex(BigInt(one.value)),
            tokenId: coin.tokenId,
            label: one.label,
            status: NoteStatus.PENDING,
            ownerAddress: secrets.owner,
            noteSecret,
            isOwned: true,
          },
        },
      ];
    });
  });
}
