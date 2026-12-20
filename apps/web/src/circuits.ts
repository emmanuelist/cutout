import { DEFAULT_CIRCUIT_MANIFEST, type ICircuitArtifacts } from "./sdk";
import { fetchOwnFile } from "./net/sameOrigin";

// Circuit files served from our own origin (public/circuits), each checked against the SHA-256
// the SDK pins before it is used. A wrong or missing file stops the proof; nothing else is tried.
export class SelfHostedCircuits implements ICircuitArtifacts {
  readonly #load: (path: string) => Promise<Uint8Array>;

  constructor(load: (path: string) => Promise<Uint8Array> = fetchOwnFile) {
    this.#load = load;
  }

  getWasm(circuit: string): Promise<Uint8Array> {
    return this.#verified(circuit, `${circuit}.wasm`, "wasmSha256");
  }

  getProvingKey(circuit: string): Promise<Uint8Array> {
    return this.#verified(circuit, "groth16_pkey.zkey", "provingKeySha256");
  }

  getVerificationKey(circuit: string): Promise<Uint8Array> {
    return this.#verified(circuit, "groth16_vkey.json", "verificationKeySha256");
  }

  async #verified(
    circuit: string,
    file: string,
    pin: "wasmSha256" | "provingKeySha256" | "verificationKeySha256",
  ): Promise<Uint8Array> {
    const expected = DEFAULT_CIRCUIT_MANIFEST[circuit]?.[pin];
    if (!expected) throw new Error(`The SDK pins no ${file} for circuit "${circuit}"`);
    const bytes = await this.#load(`/circuits/${circuit}/${file}`);
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
    const actual = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    if (actual !== expected) throw new Error(`${circuit}/${file} does not match its pinned SHA-256`);
    return bytes;
  }
}
