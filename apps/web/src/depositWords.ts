import type { Problem, SentTransaction, Step, Task } from "./wallet/deposits";

export const STEPS: Record<Step, string> = {
  checking: "Checking your pool keys…",
  pricing: "Working out the network fee…",
  send: "Sending the payment…",
  keys: "Registering your pool keys, 1 of 2…",
  "viewing-key": "Registering your pool keys, 2 of 2…",
  allow: "Allowing exactly this amount to be moved…",
  proving: "Making the proof on this device…",
  deposit: "Sending the deposit…",
  "key-list": "Getting the pool’s list of keys…",
  "take-back": "Taking the deposit back…",
  unwrap: "Turning the pool’s shares back into the coin…",
  confirming: "Waiting for the receipt…",
  "pool-record": "Looking in the pool’s public record…",
};

/** Checking means something else when there are no pool keys in it. */
export const CHECKING: Partial<Record<Task, string>> = {
  send: "Getting ready…",
  unwrap: "Looking for the pool’s shares at your address…",
};

export const WAITING_FOR = {
  keys: "Your key registration",
  "viewing-key": "Your key registration",
  allow: "Your permission for the next step",
  deposit: "Your deposit",
  "take-back": "Your request to take the deposit back",
  unwrap: "Your request to turn the shares back into the coin",
  send: "Your payment",
} satisfies Record<SentTransaction["purpose"], string>;

type Words = Record<Problem, { title: string; help: string }>;

const PROBLEMS: Words = {
  unreachable: {
    title: "Nothing was deposited.",
    help: "{chain} did not answer through the tunnel, so Cutout stopped before sending the deposit. Try again; steps already done are not repeated.",
  },
  proof: {
    title: "The proof was not finished.",
    help: "Your device could not make the proof in time, so nothing was deposited. Close other tabs and try again.",
  },
  "list-unconfirmed": {
    title: "The list of keys was not confirmed.",
    help: "The list 0xbow sent does not match the one {chain} knows, or your key is not on it yet, so Cutout did not use it. Try again in a few minutes.",
  },
  "lacks-funds": {
    title: "Not enough at your address.",
    help: "It does not cover the amount and the network fees, which are paid in {coin}. Deposit less, or add what is missing.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "The network would not take the transaction, so nothing was deposited. Try again in a minute.",
  },
  "fee-rose": {
    title: "The network fee went up.",
    help: "It is now well above the one you agreed to, so nothing was sent. Ask for the fee again.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "{chain} reverted it, so nothing was deposited. Only the network fee was spent.",
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. You can deposit again.",
  },
  unconfirmed: {
    title: "No receipt yet.",
    help: "The transaction is signed and saved, and may already be on its way. Check again: Cutout sends the same signed transaction, and the network accepts it only once.",
  },
  mismatch: {
    title: "The receipt does not match.",
    help: "The transaction succeeded, but the pool did not record this deposit in it. Do not deposit again until you know why.",
  },
  "other-tab": {
    title: "Another tab is depositing.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
  unread: {
    title: "Cutout cannot tell whether it was accepted.",
    help: "It is in a block, but {chain}’s free server no longer keeps its receipt, and a payment like this one can be turned down. Check the balance there before you send again.",
  },
  unsaved: {
    title: "Nothing was sent.",
    help: "This browser would not save a record of the transaction, and Cutout does not send one it could lose. Free some storage and try again.",
  },
};

// What differs when the money was on its way out. It stays in the pool unless the chain says otherwise.
const TAKE_BACK: Partial<Words> = {
  unreachable: {
    title: "Your money is still in the pool.",
    help: "0xbow or {chain} did not answer through the tunnel, so nothing was sent. Try again.",
  },
  proof: {
    title: "The proof was not finished.",
    help: "Your device could not make the proof in time. Your money is still in the pool. Close other tabs and try again.",
  },
  "lacks-funds": {
    title: "Not enough {coin} for the network fee.",
    help: "Your money is still in the pool. Send a little {coin} to the address under “Your wallet”, then try again.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "The network would not take the transaction, so nothing was sent. Try again in a minute. If this wallet is also on another device, the money may have been spent there: search with the phrase, under “More with this wallet”.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "{chain} reverted it, so your money is still in the pool. Only the network fee was spent. Try again.",
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Your money is still in the pool unless that one took it out.",
  },
  mismatch: {
    title: "The receipt does not match.",
    help: "The transaction succeeded, but the pool did not record this money as paid out. Compare your balance before trying again.",
  },
};

// By now the pool has paid out. What it paid is safe at the wallet's own address, but in shares.
const OUT = "The money is out of the pool, at your address, but still in shares.";
const UNWRAP: Partial<Words> = {
  unreachable: {
    title: "One step is left.",
    help: `${OUT} {chain} did not answer through the tunnel, so the last step was not sent. Try again.`,
  },
  "lacks-funds": {
    title: "Not enough {coin} for the network fee.",
    help: `${OUT} Send a little {coin} to the address under “Your wallet”, then finish.`,
  },
  refused: {
    title: "{chain} refused it.",
    help: `${OUT} Try again in a minute.`,
  },
  reverted: {
    title: "The transaction failed.",
    help: `{chain} reverted it. ${OUT} Only the network fee was spent. Try again.`,
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Read the balance before you try again.",
  },
  "other-tab": {
    title: "Another tab is using this wallet.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
};

const SEND: Partial<Words> = {
  unreachable: {
    title: "Nothing was sent.",
    help: "{chain} did not answer through the tunnel, so your money is still at your address. Try again.",
  },
  "lacks-funds": {
    title: "Not enough at your address.",
    help: "It does not cover the amount and the network fee, which is paid in {coin}, so nothing was sent. Enter less, or add what is missing.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "Nothing was sent. If the address is a contract, it may not accept this coin. Check the address, then try again.",
  },
  reverted: {
    title: "The payment failed.",
    help: "{chain} reverted it, so your money is still at your address. Only the network fee was spent.",
  },
  replaced: {
    title: "The payment was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Read the balance before you send again.",
  },
  mismatch: {
    title: "The payment does not match.",
    help: "{chain} recorded a different amount or address from the one you confirmed. Do not send again until you know why.",
  },
  "other-tab": {
    title: "Another tab is sending.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
};

// Registering moves no money: it only lets the pool pay out to this wallet's key.
const REGISTER: Partial<Words> = {
  unreachable: {
    title: "The wallet was not registered.",
    help: "{chain} did not answer through the tunnel. Your money is still in the pool. Try again; steps already done are not repeated.",
  },
  "lacks-funds": {
    title: "Not enough {coin} for the network fee.",
    help: "Your money is still in the pool. Send a little {coin} to the address under “Your wallet”, then register again.",
  },
  refused: {
    title: "{chain} refused it.",
    help: "The network would not take the transaction, so the wallet is not registered. Try again in a minute.",
  },
  reverted: {
    title: "The transaction failed.",
    help: "{chain} reverted it, so the wallet is not registered. Only the network fee was spent.",
  },
  replaced: {
    title: "The transaction was replaced.",
    help: "Another transaction from this wallet took its place, so this one can no longer happen. Register again.",
  },
  "other-tab": {
    title: "Another tab is using this wallet.",
    help: "Wait for it to finish, or close it, then try again here.",
  },
};

const FOR_TASK: Partial<Record<Task, Partial<Words>>> = { "take-back": TAKE_BACK, unwrap: UNWRAP, send: SEND, register: REGISTER };

/** What went wrong and what to do, in the words of what was being done. */
export const problemWords = (task: Task, problem: Problem) => FOR_TASK[task]?.[problem] ?? PROBLEMS[problem];
