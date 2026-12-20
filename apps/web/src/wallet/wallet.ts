import type { OpenWallet } from "./keys";
import { walletSaved } from "./saved";

export type WalletState = { phase: "none" } | { phase: "locked" } | { phase: "open"; wallet: OpenWallet };

// The keys bring the SDK with them, so they load on first use.
const keys = () => import("./keys");

/** The user's one wallet: a recovery phrase, kept on this device only sealed under a password. */
export class Wallet {
  #state: WalletState = { phase: walletSaved() ? "locked" : "none" };
  readonly #listeners = new Set<() => void>();

  get state(): WalletState {
    return this.#state;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  async newPhrase(): Promise<string> {
    const { newPhrase } = await import("./phrase");
    // Needed to save it. Starts downloading while the user writes the words down.
    keys().catch(() => undefined);
    return newPhrase();
  }

  /** Seals the phrase on this device and opens it. Replaces whatever wallet was saved before. */
  async save(phrase: string, password: string): Promise<void> {
    const { seal, walletFrom } = await keys();
    const wallet = walletFrom(phrase);
    await seal(wallet.phrase, password);
    this.#set({ phase: "open", wallet });
  }

  async unlock(password: string): Promise<void> {
    const wallet = await (await keys()).unseal(password);
    this.#set(wallet ? { phase: "open", wallet } : { phase: "none" });
  }

  lock(): void {
    this.#set({ phase: walletSaved() ? "locked" : "none" });
  }

  #set(state: WalletState) {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}

/** The app's one wallet. */
export const wallet = new Wallet();
