import { describe, expect, it } from "vitest";
import { BSC, NATIVE } from "./networks";
import { linkCode, linkFor, readLink, type PaymentLink } from "./paymentLink";

const hex = (byte: string) => `0x${byte.repeat(32)}` as const;
const link: PaymentLink = {
  network: "sepolia",
  tokenId: NATIVE,
  amount: 1_234_500_000_000_000n,
  paymentId: hex("0a"),
  noteAddressHash: hex("1b"),
  paymentPubKey: hex("fe"),
  expiresAt: 1_800_000_000,
};
const ORIGIN = "https://cutout.example";
const now = 1_799_000_000_000;
const USDT = BSC.coins[1]?.tokenId ?? NATIVE;

describe("a payment link", () => {
  it("comes back exactly as it was written, on both networks", () => {
    expect(readLink(new URL(linkFor(link, ORIGIN)).hash, now)).toEqual({ ok: link });
    const bnb: PaymentLink = { ...link, network: "bsc", amount: 1n };
    expect(readLink(new URL(linkFor(bnb, ORIGIN)).hash, now)).toEqual({ ok: bnb });
  });

  it("says which coin it asks for, and an earlier link still asks for the chain's own", () => {
    const usdt: PaymentLink = { ...link, network: "bsc", tokenId: USDT, amount: 5n * 10n ** 18n };
    expect(readLink(new URL(linkFor(usdt, ORIGIN)).hash, now)).toEqual({ ok: usdt });
    // Written by the version of Cutout that was live on 2026-12-24.
    const earlier = "#pay=AQCqNqcAAAAAAARixW35qAAKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKChsbGxsbGxsbGxsbGxsbGxsbGxsbGxsbGxsbGxsbGxsb_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v4Aa0nSAKoupRg";
    expect(readLink(earlier, now)).toEqual({ ok: link });
    // And that version can still read what this one writes for the same coin.
    expect(new URL(linkFor(link, ORIGIN)).hash).toBe(earlier);
  });

  it("is refused when it asks for a coin the network's pool does not take", () => {
    const unknown: PaymentLink = { ...link, network: "bsc", tokenId: BSC.deployment.poolAddress };
    expect(readLink(new URL(linkFor(unknown, ORIGIN)).hash, now)).toEqual({ problem: "damaged" });
    expect(readLink(new URL(linkFor({ ...link, tokenId: USDT }, ORIGIN)).hash, now)).toEqual({ problem: "damaged" });
  });

  it("carries everything after the #, which a browser never sends to a server", () => {
    const { origin, pathname, search, hash } = new URL(linkFor(link, ORIGIN));
    expect({ origin, pathname, search }).toEqual({ origin: ORIGIN, pathname: "/", search: "" });
    expect(hash).toMatch(/^#pay=[A-Za-z0-9_-]+$/);
    expect(linkFor(link, ORIGIN).length).toBeLessThan(220);
    expect(linkFor({ ...link, network: "bsc", tokenId: USDT }, ORIGIN).length).toBeLessThan(250);
  });

  it("has a short name that both people can read out, and that another link does not share", () => {
    expect(linkCode(link)).toMatch(/^[0-9a-f]{4} [0-9a-f]{4}$/);
    expect(linkCode({ paymentId: link.paymentId, noteAddressHash: link.noteAddressHash })).toBe(linkCode(link));
    expect(linkCode({ ...link, paymentId: hex("0c") })).not.toBe(linkCode(link));
    expect(linkCode({ ...link, noteAddressHash: hex("0c") })).not.toBe(linkCode(link));
  });

  it("is refused when any one character is changed, or the end is missing", () => {
    const { hash } = new URL(linkFor(link, ORIGIN));
    const start = "#pay=".length;
    for (let i = start; i < hash.length; i++) {
      const other = hash[i] === "A" ? "B" : "A";
      expect(readLink(hash.slice(0, i) + other + hash.slice(i + 1), now)).toEqual({ problem: "damaged" });
    }
    expect(readLink(hash.slice(0, -3), now)).toEqual({ problem: "damaged" });
    expect(readLink("#pay=", now)).toEqual({ problem: "damaged" });
    expect(readLink("#pay=%%%", now)).toEqual({ problem: "damaged" });
  });

  it("is refused once it has expired", () => {
    const { hash } = new URL(linkFor(link, ORIGIN));
    expect(readLink(hash, link.expiresAt * 1000 + 1)).toEqual({ problem: "expired" });
  });

  it("is refused when a value could not be paid to", () => {
    const beyondField = `0x${"ff".repeat(32)}` as const;
    for (const bad of [{ amount: 0n }, { noteAddressHash: beyondField }, { noteAddressHash: hex("00") }, { paymentId: beyondField }]) {
      expect(readLink(new URL(linkFor({ ...link, ...bad }, ORIGIN)).hash, now)).toEqual({ problem: "damaged" });
    }
  });

  it("ignores any other address", () => {
    expect(readLink("", now)).toBeUndefined();
    expect(readLink("#wallet-title", now)).toBeUndefined();
  });
});
