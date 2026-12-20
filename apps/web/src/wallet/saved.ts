// Where the sealed phrase is kept. localStorage, because the tunnel deletes its own IndexedDB
// databases, whose names also start with "cutout-", each time it opens.
export const WALLET_PREFIX = "cutout-wallet";
export const PHRASE_KEY = "phrase";

export function walletSaved(): boolean {
  try {
    return localStorage.getItem(`${WALLET_PREFIX}:${PHRASE_KEY}`) !== null;
  } catch {
    return false; // storage is blocked; saving a wallet will say so
  }
}
