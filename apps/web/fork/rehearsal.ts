// One payment between two people, from the first deposit to a new address, and everything found again from
// the recovery phrases alone. Every object here is the one the app's screens drive, on a private copy of
// BNB Chain (world.ts). Nothing is spent.
import { writeFile } from "node:fs/promises";
import { generateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { erc20Abi, formatEther, parseEther, toHex, type Address, type Hex } from "viem";
import { expect } from "vitest";
import { PP_YIELD_TOKEN_ABI } from "../src/sdk";
import { worth } from "../src/wallet/coins";
import { roomFor } from "../src/wallet/deposits";
import { walletFrom } from "../src/wallet/keys";
import { approvalsOn } from "../src/wallet/networkApprovals";
import { depositsOn } from "../src/wallet/networkDeposits";
import { linksOn } from "../src/wallet/networkLinks";
import { ratesOf } from "../src/wallet/networkRates";
import { recoveryOn } from "../src/wallet/networkRecovery";
import { withdrawalsOn } from "../src/wallet/networkWithdrawals";
import { BSC, type Coin } from "../src/wallet/networks";
import { linkFor, readLink } from "../src/wallet/paymentLink";
import type { Withdrawal } from "../src/wallet/withdrawals";
import { approve, asked, chain, relayed, send, shortfall } from "./world";

/** An address with a great deal of USDT on the real chain. This copy signs for it. */
const USDT_HOLDER: Address = "0xF977814e90dA44bFA03b6295A0616a897441aceC";

/** What the app builds for an open wallet (DepositPanel.tsx). */
function deviceOf(phrase: string) {
  const wallet = walletFrom(phrase);
  const approvals = approvalsOn(BSC);
  const rates = ratesOf(BSC, wallet);
  return {
    ...wallet,
    approvals,
    rates,
    deposits: depositsOn(BSC, wallet, rates),
    withdrawals: withdrawalsOn(BSC, wallet, approvals, rates),
    recovery: recoveryOn(BSC, wallet),
    links: linksOn(BSC, wallet),
  };
}
const newDevice = () => deviceOf(generateMnemonic(wordlist));

type Works = { state: { problem?: string | undefined } };
/** The app keeps its problems in its state. Here, any of them ends the rehearsal. */
const went = async (part: Works, work: Promise<unknown>) => {
  await work;
  expect(part.state.problem).toBeUndefined();
};
const present = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`${what} is missing`);
  return value;
};

/** As it would stand inside a request or a transaction: without 0x, and a number as a 32-byte word. */
const inside = (value: Hex | bigint) => (typeof value === "bigint" ? toHex(value, { size: 32 }) : value).slice(2).toLowerCase();
const word = (value: Hex) => inside(BigInt(value));
/** Everything about a private transaction that a server could tell it by. */
const marksOf = ({ spends, nullifier, change, pays, recipient, amount, fee, withdrawn }: Withdrawal) => ({
  "the note it spends": word(spends),
  "its nullifier": word(nullifier),
  "the note it leaves": word(change.commitment),
  "what the note holds": word(change.value),
  "where it goes": inside(recipient),
  ...(pays && { "the link": inside(pays.paymentId), "the note it makes": word(pays.commitment) }),
  ...(BigInt(amount) > 0n && { "its amount": word(amount) }),
  "its fee": word(fee),
  "its hash": inside(present(withdrawn, "The withdrawal").hash),
});
/** `control` is something that is there, so that a search that finds nothing is known to have looked. */
function namesNone(text: string, marks: Record<string, string>, where: string, control: string) {
  const lower = text.toLowerCase();
  expect(lower, where).toContain(control);
  expect(Object.keys(marks).filter((what) => lower.includes(marks[what] ?? "")), where).toEqual([]);
}

/** What anyone can read about a transaction on the chain. */
async function publicPart(hash: Hex) {
  const [{ from, to, input }, { logs, gasUsed }] = await Promise.all([chain.getTransaction({ hash }), chain.getTransactionReceipt({ hash })]);
  return { gasUsed, text: JSON.stringify([from, to, input, logs.map(({ address, topics, data }) => [address, topics, data])]) };
}

type Sums = { deposit: string; asks: string; takes: string };
export async function rehearse(coin: Coin, sums: Sums): Promise<void> {
  const { vault, tokenId, name } = coin;
  const [deposit, asks, takes] = [parseEther(sums.deposit), parseEther(sums.asks), parseEther(sums.takes)];
  const held = (who: Address, token = vault?.token) =>
    token ? chain.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] }) : chain.getBalance({ address: who });
  const rate = () => (vault ? chain.readContract({ address: tokenId, abi: PP_YIELD_TOKEN_ABI, functionName: "exchangeRate" }) : Promise.resolve(undefined));
  const units = `${vault?.shares ?? name} in the pool`;

  const record: Record<string, unknown>[] = [];
  const startedAt = Date.now();
  const say = (step: string, facts: Record<string, unknown> = {}) => {
    const row = { step, ...facts };
    record.push(row);
    const text = Object.entries(facts).map(([key, value]) => `${key} ${typeof value === "bigint" ? value.toLocaleString("en") : String(value)}`);
    process.stdout.write(`${String(Math.round((Date.now() - startedAt) / 1000)).padStart(4)} s  ${name}: ${[step, ...text].join(" · ")}\n`);
  };
  const lastRelay = () => {
    const { gasUsed, priced } = present(relayed.at(-1), "The relayed transaction");
    // It would not send what costs more than it asked for.
    expect(gasUsed <= priced, "the relayer's price covers the gas").toBe(true);
    return { "gas used": gasUsed, "gas in the price": priced };
  };

  const payer = newDevice();
  const payee = newDevice();
  say("starts from a copy of BNB Chain", { block: await chain.getBlockNumber() });

  // The payer's address is funded, as from any wallet.
  await went(payer.deposits, payer.deposits.refresh());
  const bare = roomFor(present(payer.deposits.state.account, "The account"), coin, false);
  expect(bare).toMatchObject({ ready: false, missing: vault ? bare.least : present(bare.least, "The pool's least") + bare.fees });
  await chain.setBalance({ address: payer.address, value: (vault ? 0n : deposit) + bare.fees });
  if (vault) await send({ from: USDT_HOLDER, address: vault.token, abi: erc20Abi, functionName: "transfer", args: [payer.address, deposit] });
  await went(payer.deposits, payer.deposits.refresh());
  expect(roomFor(present(payer.deposits.state.account, "The account"), coin, false).ready).toBe(true);
  say("the payer's address is funded", { least: formatEther(present(bare.least, "The pool's least")), has: formatEther(await held(payer.address)) });

  await went(payer.deposits, payer.deposits.deposit(deposit, tokenId));
  const { transactions, receipts } = payer.deposits.state;
  expect(transactions.map(({ purpose, outcome }) => [purpose, outcome])).toEqual(
    ["keys", "viewing-key", ...(vault ? ["allow"] : []), "deposit"].map((purpose) => [purpose, "succeeded"]),
  );
  const made = present(transactions.at(-1), "The deposit");
  const { hash, note } = { hash: made.hash, note: present(made.note, "The deposit's note") };
  const { deposited } = present(receipts.get(hash), "The deposit's receipt");
  const paidIn = deposited?.paid ?? deposited?.value ?? 0n;
  expect(deposited?.value).toBe(BigInt(note.value));
  // Never more than was typed, and no more than a hair less.
  expect(paidIn <= deposit && deposit - paidIn < deposit / 50_000n).toBe(true);
  if (vault) expect(await held(payer.address)).toBe(deposit - paidIn);
  for (const { purpose, hash } of transactions) say(`the payer's own transaction: ${purpose}`, { "gas used": (await chain.getTransactionReceipt({ hash })).gasUsed });
  say("the deposit is in the pool", { paid: formatEther(paidIn), holds: `${formatEther(BigInt(note.value))} ${units}` });

  // The payee has never held a coin. Their link reaches the payer as text.
  const link = present(await payee.links.make(asks, tokenId), "The link");
  const opened = readLink(new URL(linkFor(link, "https://cutout.example")).hash);
  if (!opened || !("ok" in opened)) throw new Error("The link did not open");
  expect(opened.ok).toEqual(link);

  // Not before 0xbow approves the deposit.
  const deposits = [{ hash, note }];
  await payer.approvals.check(deposits);
  expect(payer.approvals.state.answers.get(hash)?.approved).toBe(false);
  await payer.withdrawals.begin({ hash, note }, asks, opened.ok);
  expect(payer.withdrawals.state.problem).toBe("not-approved");
  await approve(await payer.approvals.labelOf(note));
  await payer.approvals.check(deposits);
  expect(payer.approvals.state.answers.get(hash)?.approved).toBe(true);
  say("the deposit is approved, on this copy only");

  // The payment.
  const own = { "the payer": inside(payer.address), "the payee": inside(payee.address) };
  const pool = inside(BSC.deployment.poolAddress);
  asked.length = 0;
  await went(payer.withdrawals, payer.withdrawals.begin({ hash, note }, opened.ok.amount, opened.ok));
  const offer = present(payer.withdrawals.state.offer, "The offer");
  await went(payer.withdrawals, payer.withdrawals.confirm());
  const payment = present(payer.withdrawals.state.withdrawals.at(-1), "The payment");
  expect(payment).toMatchObject({ outcome: "succeeded", amount: toHex(asks) });
  const paymentPart = await publicPart(present(payment.withdrawn, "The payment").hash);
  namesNone(paymentPart.text, { ...own, "the amount": inside(asks), "the units": inside(offer.units) }, "the payment on the chain", word(payment.nullifier));
  namesNone(asked.join("\n"), { ...own, ...marksOf(payment), "the units": inside(offer.units) }, "what the payer asked the servers", pool);
  say("the payer pays the link", { asked: formatEther(asks), fee: `${formatEther(BigInt(payment.fee))} ${units}`, "at most": formatEther(offer.maxFee), ...lastRelay() });

  // The payee finds it, on the device that made the link and on one that has only the phrase.
  asked.length = 0;
  await went(payee.links, payee.links.check());
  const received = present(payee.links.state.arrived, "The money");
  expect(BigInt(received.note.value)).toBe(offer.units);
  expect(worth(coin, offer.units, await rate()) >= asks).toBe(true);
  const other = deviceOf(payee.phrase);
  await went(other.recovery, other.recovery.find());
  expect(other.recovery.state.last?.found).toMatchObject([{ kind: "payment", hash: received.hash, note: { commitment: received.note.commitment, value: received.note.value } }]);
  say("the payee finds it", { worth: formatEther(worth(coin, offer.units, await rate())) });

  // The pool must know the payee first. The relayer does that, out of what was paid.
  const target = newDevice().address;
  const paid = { hash: received.hash, note: received.note };
  await went(payee.withdrawals, payee.withdrawals.begin(paid, takes, target));
  expect(payee.withdrawals.state.offer).toMatchObject({ registers: true, amount: 0n, recipient: payee.address });
  await went(payee.withdrawals, payee.withdrawals.confirm());
  const registered = present(payee.withdrawals.state.withdrawals.at(-1), "The registration");
  expect(registered).toMatchObject({ outcome: "succeeded", registers: true, withdrawn: { paid: { to: payee.address, received: "0x0" } } });
  namesNone((await publicPart(present(registered.withdrawn, "The registration").hash)).text, { "the payer": own["the payer"] }, "the registration on the chain", own["the payee"]);
  say("the relayer makes the payee known to the pool", { fee: `${formatEther(BigInt(registered.fee))} ${units}`, ...lastRelay() });

  // Out to a new address.
  await went(payee.withdrawals, payee.withdrawals.begin(paid, takes, target));
  if (vault) {
    // If the vault paid less than was agreed, the router would undo it all, and the money would still be there.
    shortfall.by = 10n ** 16n;
    await payee.withdrawals.confirm();
    shortfall.by = 0n;
    expect(payee.withdrawals.state).toMatchObject({ problem: "refused", withdrawals: [{ registers: true }, { outcome: "refused" }] });
    expect(await held(target)).toBe(0n);
    say("a payout that would come up short is undone");
    await went(payee.withdrawals, payee.withdrawals.begin(paid, takes, target));
  }
  expect(payee.withdrawals.state.offer).toMatchObject({ registers: false, amount: takes });
  await went(payee.withdrawals, payee.withdrawals.confirm());
  const withdrawal = present(payee.withdrawals.state.withdrawals.at(-1), "The withdrawal");
  const arrived = await held(target);
  expect(withdrawal).toMatchObject({ outcome: "succeeded", withdrawn: { paid: { to: target, received: toHex(arrived) } } });
  // Never less than was asked for, and no more than a hair over.
  expect(vault ? arrived >= takes && arrived - takes < takes / 1_000_000n : arrived === takes).toBe(true);
  namesNone((await publicPart(present(withdrawal.withdrawn, "The withdrawal").hash)).text, own, "the withdrawal on the chain", inside(target));
  namesNone(asked.join("\n"), { ...own, ...marksOf(registered), ...marksOf(withdrawal) }, "what the payee asked the servers", pool);
  say("the payee withdraws to a new address", { asked: formatEther(takes), arrived: formatEther(arrived), fee: `${formatEther(BigInt(withdrawal.fee))} ${units}`, ...lastRelay() });
  if (vault) expect(await chain.getBalance({ address: target })).toBe(0n);
  // The payee's own address has never held or sent a thing.
  const neverUsed = [chain.getBalance({ address: payee.address }), chain.getTransactionCount({ address: payee.address }), held(payee.address), held(payee.address, vault && tokenId)];
  expect((await Promise.all(neverUsed)).map(Number)).toEqual([0, 0, 0, 0]);

  // Both devices are lost. All that is left is the two phrases.
  localStorage.clear();
  const found = async (phrase: string) => {
    const device = deviceOf(phrase);
    await went(device.recovery, device.recovery.find());
    return { device, found: device.recovery.state.last?.found ?? [] };
  };
  const { device: payeeAgain, found: rests } = await found(payee.phrase);
  expect(rests).toMatchObject([{ kind: "change", note: { value: withdrawal.change.value } }]);
  const [rest] = rests as [(typeof rests)[0]];
  const last = newDevice().address;
  await went(payeeAgain.withdrawals, payeeAgain.withdrawals.begin(rest, "all", last));
  const all = present(payeeAgain.withdrawals.state.offer, "The offer").amount;
  await went(payeeAgain.withdrawals, payeeAgain.withdrawals.confirm());
  const allArrived = await held(last);
  expect(allArrived >= all).toBe(true);
  say("from the phrase alone, the payee withdraws the rest", { shown: formatEther(all), arrived: formatEther(allArrived) });

  const { device: payerAgain, found: kept } = await found(payer.phrase);
  expect(kept).toMatchObject([{ kind: "change", note: { value: payment.change.value } }]);
  const [change] = kept as [(typeof kept)[0]];
  const before = await held(payer.address);
  await went(payerAgain.deposits, payerAgain.deposits.takeBack(change.hash, undefined, change.note));
  const steps = payerAgain.deposits.state.transactions;
  expect(steps.map(({ purpose, outcome }) => [purpose, outcome])).toEqual(["take-back", ...(vault ? ["allow", "unwrap"] : [])].map((purpose) => [purpose, "succeeded"]));
  const receiptOf = (at: number) => payerAgain.deposits.state.receipts.get(present(steps.at(at), "The take-back").hash);
  expect(receiptOf(0)?.returned).toMatchObject({ value: BigInt(change.note.value), to: payer.address });
  const back = vault ? present(receiptOf(-1)?.paid, "The payout").value : BigInt(change.note.value);
  const fees = vault ? 0n : present(receiptOf(0)?.fee, "The fee");
  expect((await held(payer.address)) - before).toBe(back - fees);
  if (vault) expect(await held(payer.address, tokenId)).toBe(0n);
  for (const { purpose, hash } of steps) say(`the payer's own transaction: ${purpose}`, { "gas used": (await chain.getTransactionReceipt({ hash })).gasUsed });
  say("from the phrase alone, the payer takes the rest back", { out: `${formatEther(BigInt(change.note.value))} ${units}`, got: formatEther(back) });
  expect((await found(payer.phrase)).found).toEqual([]);
  say("nothing of the payer's is left in the pool");

  const folder = process.env.SAVE_TO;
  if (folder) await writeFile(`${folder}/E-031-rehearsal-${name.toLowerCase()}.json`, `${JSON.stringify({ at: new Date(startedAt).toISOString(), sums, steps: record }, (_, value: unknown) => (typeof value === "bigint" ? String(value) : value), 2)}\n`);
}
