import { bytesToHex, concat, hexToBytes, keccak256, numberToHex, type Hex } from "viem";
import { coinOf } from "./coins";
import { NATIVE, NETWORKS, type Network } from "./networks";

/**
 * What one person gives another to be paid inside the pool. It names nobody: the note address is a
 * hash that only its maker can open, and the key is made for this one link.
 */
export type PaymentLink = {
  network: Network["key"];
  /** The coin it asks for, as the pool names it. */
  tokenId: Hex;
  /** What the payer is asked for, in that coin's smallest unit. */
  amount: bigint;
  /** The pool publishes its hash beside the payment, so that the link's maker can find it. */
  paymentId: Hex;
  /** Where the money goes: Poseidon(owner, secret), with both kept by the link's maker. */
  noteAddressHash: Hex;
  /** The payment's details are encrypted to this key. */
  paymentPubKey: Hex;
  /** Seconds since 1970. */
  expiresAt: number;
};

export type LinkRead = { ok: PaymentLink } | { problem: "damaged" | "expired" };

const START = "#pay=";
// version, chain, coin, amount, payment id, note address, key, expiry, checksum. The first version had no
// coin, and still asks for the chain's own, so that a link and a page of different ages understand each other.
const LAYOUTS = new Map([
  [1, [1, 4, 0, 12, 32, 32, 32, 5, 4]],
  [2, [1, 4, 20, 12, 32, 32, 32, 5, 4]],
]);
/** The largest number the pool's proofs can hold. A bigger one would come out as a different note. */
export const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

/** A short name for a link, the same on both people's screens. It tells links apart, and proves nothing. */
export const linkCode = ({ paymentId, noteAddressHash }: Pick<PaymentLink, "paymentId" | "noteAddressHash">): string => {
  const hash = keccak256(concat([paymentId, noteAddressHash]));
  return `${hash.slice(2, 6)} ${hash.slice(6, 10)}`;
};

const checksum = (body: Uint8Array) => hexToBytes(keccak256(body)).subarray(0, 4);

/** After the #, so opening the link never tells a server what is in it. */
export function linkFor(link: PaymentLink, origin: string): string {
  const own = BigInt(link.tokenId) === BigInt(NATIVE);
  const body = hexToBytes(
    `0x${[
      numberToHex(own ? 1 : 2, { size: 1 }),
      numberToHex(NETWORKS[link.network].id, { size: 4 }),
      own ? "0x" : numberToHex(BigInt(link.tokenId), { size: 20 }),
      numberToHex(link.amount, { size: 12 }),
      link.paymentId,
      link.noteAddressHash,
      link.paymentPubKey,
      numberToHex(link.expiresAt, { size: 5 }),
    ]
      .map((part) => part.slice(2))
      .join("")}`,
  );
  return `${origin}/${START}${toText(new Uint8Array([...body, ...checksum(body)]))}`;
}

/** Undefined when the address holds no payment link at all. Money sent to a damaged one would be lost, so it is refused. */
export function readLink(hash: string, now = Date.now()): LinkRead | undefined {
  if (!hash.startsWith(START)) return undefined;
  const text = hash.slice(START.length);
  const bytes = fromText(text);
  const sizes = LAYOUTS.get(bytes?.[0] ?? 0);
  if (!bytes || bytes.length !== sizes?.reduce((a, b) => a + b, 0) || toText(bytes) !== text) return { problem: "damaged" };
  const parts: Hex[] = [];
  let at = 0;
  for (const size of sizes) {
    parts.push(bytesToHex(bytes.subarray(at, at + size)));
    at += size;
  }
  const [, chain, token, amount, paymentId, noteAddressHash, paymentPubKey, expiry, sum] = parts as [Hex, Hex, Hex, Hex, Hex, Hex, Hex, Hex, Hex];
  const network = Object.values(NETWORKS).find(({ id }) => id === Number(chain));
  const coin = network && coinOf(network, token === "0x" ? NATIVE : token);
  if (
    sum !== bytesToHex(checksum(bytes.subarray(0, bytes.length - 4))) ||
    !network ||
    !coin ||
    BigInt(amount) === 0n ||
    ![paymentId, noteAddressHash].every((value) => BigInt(value) > 0n && BigInt(value) < FIELD)
  ) {
    return { problem: "damaged" };
  }
  const expiresAt = Number(expiry);
  if (now > expiresAt * 1000) return { problem: "expired" };
  return { ok: { network: network.key, tokenId: coin.tokenId, amount: BigInt(amount), paymentId, noteAddressHash, paymentPubKey, expiresAt } };
}

const toText = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

function fromText(text: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return undefined;
  try {
    return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}
