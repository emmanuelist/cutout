import { generateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";

// Apart from the keys, which bring the whole SDK, so that a new phrase appears quickly.
/** Twelve words from 128 bits of the browser's own randomness. */
export const newPhrase = () => generateMnemonic(wordlist, 128);
