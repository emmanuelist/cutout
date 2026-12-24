import type { WithdrawProblem, WithdrawStep } from "./wallet/withdrawals";

export const STEPS: Record<WithdrawStep, string> = {
  checking: "Checking your deposit…",
  approval: "Checking the approved list…",
  history: "Getting the pool’s history…",
  price: "Asking the relayer for its fee…",
  proving: "Making the proof on this device…",
  sending: "Handing it to the relayer…",
  confirming: "Looking for it in the pool’s log…",
};

export const HELP: Partial<Record<WithdrawStep, string>> = {
  confirming:
    "Keep this page open. It is usually there within a minute. If the relayer’s answer was lost on the way, Cutout looks for five minutes, until it is sure either way.",
  history:
    "Keep this page open. The proof hides your deposit among all the others, so it needs the whole history, {history} on {chain}. On a slow line this can take more than ten minutes.",
};

const SAFE = "Your money is still in the pool.";
type Words = { title: string; help: string };

export const PROBLEMS: Record<WithdrawProblem, Words> = {
  unreachable: {
    title: "Nothing was sent.",
    help: `0xbow or {chain} did not answer through the tunnel. ${SAFE} Try again; what has already arrived is kept.`,
  },
  "list-unconfirmed": {
    title: "The pool’s history was not confirmed.",
    help: `What 0xbow sent does not match {chain}, or does not have your deposit yet, so Cutout did not use it. ${SAFE} Try again in a few minutes.`,
  },
  "not-approved": {
    title: "This deposit is not on the approved list.",
    help: `It may have been taken off. ${SAFE} You can still take it back to the address it came from.`,
  },
  proof: {
    title: "The proof was not finished.",
    help: `Your device could not make the proof in time, so nothing was sent. ${SAFE} Close other tabs and try again.`,
  },
  "files-missing": {
    title: "The proving files did not finish downloading.",
    help: `Every visit downloads them when the page loads, and this one did not finish, so nothing was sent. Fetching one now would tell this site when you withdraw. ${SAFE} Reload the page, wait a minute, then withdraw.`,
  },
  "too-much": {
    title: "That leaves too little for the fee.",
    help: `The relayer’s fee comes out of the same deposit. ${SAFE} Enter a smaller amount.`,
  },
  "already-paid": {
    title: "This link is already paid.",
    help: "The same payment twice would be money that nobody could spend, so Cutout does not send it. To pay again, ask for a new link.",
  },
  "own-link": {
    title: "You made this link yourself.",
    help: "Give it to the person who should pay you. Nothing was sent.",
  },
  "link-expired": {
    title: "This payment link has expired.",
    help: "Nothing was sent. Ask for a new one.",
  },
  unregistered: {
    title: "This wallet is not registered yet.",
    help: `On {chain} the pool takes a new wallet’s key only from the wallet’s own address, which needs a little {coin} for the network fee. ${SAFE} Send some there if it has none, then register.`,
  },
  "fee-rose": {
    title: "The fee went up.",
    help: `Nothing was sent. ${SAFE} Check the new fee below, and confirm it if you agree.`,
  },
  unsaved: {
    title: "Nothing was sent.",
    help: `This browser would not save a record of the withdrawal, and Cutout does not send one it could lose. ${SAFE} Free some storage and try again.`,
  },
  "other-tab": {
    title: "Another tab is using this wallet.",
    help: "Wait for it to finish, or close it, then reload this page.",
  },
  "not-sent": {
    title: "Nothing was sent.",
    help: `The tunnel closed, or the relayer’s price ran out before the proof was ready. ${SAFE} Try again.`,
  },
  refused: {
    title: "The relayer refused it.",
    help: "It did not send this withdrawal. The network fee may have risen since it named its price, the address may not accept money, or another device with the same recovery phrase may have spent this money. Try again in a minute: Cutout then checks that in the pool’s newest history.",
  },
  unconfirmed: {
    title: "Not in the pool’s log yet.",
    help: "The relayer may still be sending it. Look again in a minute. It can only happen once, and only to the address you chose.",
  },
  lapsed: {
    title: "The withdrawal did not happen.",
    help: `The relayer’s price has run out and the pool has no record of it. ${SAFE} You can try again.`,
  },
  replaced: {
    title: "This withdrawal cannot happen.",
    help: "The pool’s record shows this money as spent, and this device has no record of sending it. Another device with the same recovery phrase may have. Search below for what is left.",
  },
};

/** What differs when the money goes to a payment link, inside the pool. */
export const PAY_PROBLEMS: Partial<Record<WithdrawProblem, Words>> = {
  "files-missing": {
    title: "The proving files did not finish downloading.",
    help: `Every visit downloads them when the page loads, and this one did not finish, so nothing was sent. Fetching one now would tell this site when you pay. ${SAFE} Reload the page, wait a minute, then pay.`,
  },
  "too-much": {
    title: "The deposit does not cover the fee.",
    help: `It holds the amount, but the relayer’s fee comes out of it too. ${SAFE} Deposit more, or ask for a link with a smaller amount.`,
  },
  unregistered: {
    title: "This wallet is not registered yet.",
    help: `Money that was paid to you can be paid on only once the pool knows this wallet’s key. ${SAFE} Registering takes a network fee from this wallet’s own address, which then shows on {chain} as a user of the pool.`,
  },
  unsaved: {
    title: "Nothing was sent.",
    help: `This browser would not save a record of the payment, and Cutout does not send one it could lose. ${SAFE} Free some storage and try again.`,
  },
  refused: {
    title: "The relayer refused it.",
    help: "It did not send this payment. The network fee may have risen since it named its price, or another device with the same recovery phrase may have spent this money. Try again in a minute: Cutout then checks that in the pool’s newest history.",
  },
  unconfirmed: {
    title: "Not in the pool’s log yet.",
    help: "The relayer may still be sending it. Look again in a minute. It can only happen once, and only to this link.",
  },
  lapsed: {
    title: "The payment did not happen.",
    help: `The relayer’s price has run out and the pool has no record of it. ${SAFE} You can try again.`,
  },
  replaced: {
    title: "This payment cannot happen.",
    help: "The pool’s record shows the money for it as spent, and this device has no record of sending it. Another device with the same recovery phrase may have. Search below for what is left.",
  },
};

/** Why a payment link cannot be used. Money sent to a damaged one would be lost. */
export const LINK_PROBLEMS: Record<"damaged" | "expired", Words> = {
  damaged: {
    title: "This payment link is damaged.",
    help: "Part of it is missing or changed, and money paid to it would be lost, so Cutout does not use it. Ask for it again, and copy all of it.",
  },
  expired: {
    title: "This payment link has expired.",
    help: "Ask whoever sent it for a new one.",
  },
};
