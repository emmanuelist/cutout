import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { concat, keccak256, stringToBytes, toBytes, toHex, type Address, type Hex } from "viem";
import { mnemonicToAccount, type HDAccount } from "viem/accounts";
import {
  APP_IDENTIFIER,
  AtRestDecryptionError,
  CryptoService,
  EncryptedStorageService,
  LocalStorageService,
  type IStorageService,
} from "../sdk";
import { PHRASE_KEY, WALLET_PREFIX } from "./saved";

/** An unlocked wallet. It exists only in memory. */
export type OpenWallet = { address: Address; phrase: string; account: HDAccount; storage: IStorageService };

export class WrongPassword extends Error {
  override name = "WrongPassword";
}
export class InvalidPhrase extends Error {
  override name = "InvalidPhrase";
}

/** Twelve words from 128 bits of the browser's own randomness. */
export const newPhrase = () => generateMnemonic(wordlist, 128);

export function walletFrom(words: string): OpenWallet {
  const phrase = words.trim().toLowerCase().split(/\s+/).join(" ");
  if (!validateMnemonic(phrase, wordlist)) throw new InvalidPhrase();
  const account = mnemonicToAccount(phrase);
  return { address: account.address, phrase, account, storage: storageFor(account) };
}

// The SDK's own sealed store, which also makes every wrong guess slow to try.
const sealedBy = (password: string) =>
  new EncryptedStorageService({ inner: new LocalStorageService({ prefix: WALLET_PREFIX }), passphrase: password });

export const seal = (phrase: string, password: string): Promise<void> => sealedBy(password).set(PHRASE_KEY, phrase);

/** Opens the saved wallet, or returns undefined if there is none. */
export async function unseal(password: string): Promise<OpenWallet | undefined> {
  try {
    const phrase = await sealedBy(password).get<string>(PHRASE_KEY);
    return phrase === null ? undefined : walletFrom(phrase);
  } catch (error) {
    if (error instanceof AtRestDecryptionError) throw new WrongPassword();
    throw error;
  }
}

// Deposit records hold note secrets, so they are sealed too, under a key only the phrase can give.
// That key is already random, so the slow password hardening would add nothing here.
function storageFor(account: HDAccount): IStorageService {
  const { privateKey } = account.getHdKey();
  if (!privateKey) throw new InvalidPhrase();
  const key = keccak256(concat([privateKey, stringToBytes("cutout records v1")]));
  return new EncryptedStorageService({
    inner: new LocalStorageService({ prefix: `cutout-records-${keccak256(key).slice(2, 14)}` }),
    passphrase: toBytes(key),
    kdfParams: { N: 1 << 10, r: 8, p: 1, dkLen: 32 },
  });
}

// The message Privacy Pools' own sample app signs to derive pool keys, word for word (monorepo
// apps/sample-web/src/secretDerivationPayload.ts, c06c4b9). Any change here would change every key.
const PURPOSE =
  "This signature is used to deterministically derive application-specific secrets from your master seed. It is not a transaction and will not cost any gas.";

export async function protocolKeysOf(account: HDAccount) {
  const revocableKeyIndex: Hex = "0x0";
  const addressHash = keccak256(toBytes(account.address));
  const signature = await account.signTypedData({
    domain: {
      name: "Standardized Secret Derivation",
      version: "1",
      verifyingContract: "0x0000000000000000000000000000000000000000",
      salt: keccak256(toHex(APP_IDENTIFIER)),
    },
    types: {
      SecretDerivation: [
        { name: "purpose", type: "string" },
        { name: "addressHash", type: "bytes32" },
      ],
    },
    primaryType: "SecretDerivation",
    message: { purpose: PURPOSE, addressHash },
  });
  const keys = new CryptoService().deriveKeysFromSignature({
    signature,
    signerAddress: account.address,
    revocableKeyIndex,
    addressHash,
  });
  return { ...keys, revocableKeyIndex };
}
