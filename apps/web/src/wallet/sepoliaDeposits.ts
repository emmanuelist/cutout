import {
  BaseError,
  decodeEventLog,
  InsufficientFundsError,
  isAddressEqual,
  keccak256,
  parseAbi,
  RpcRequestError,
  toHex,
  TransactionReceiptNotFoundError,
  type TransactionReceipt,
} from "viem";
import { sepolia } from "viem/chains";
import { SelfHostedCircuits } from "../circuits";
import { RoutedHttpClient } from "../net/sdkHttpClient";
import { ownFile } from "../net/sameOrigin";
import { tunnel } from "../net/tunnel";
import {
  AddressSchema,
  createEvmPoolVaultInteractor,
  HttpASPDataProvider,
  PoolSessionBuilder,
  RelayerInteractor,
  ViemRPCInteractor,
  type PoolSession,
  type PreparedTransaction,
} from "../sdk";
import { Deposits, ListUnconfirmed, ProofFailed, Refused, type Call, type DepositChain, type Journal, type Receipt, type SentTransaction } from "./deposits";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { sepoliaKeyList } from "./sepoliaKeyList";
import { KeysUnconfirmed, readyTakeBack } from "./takeBack";
import { NATIVE, SEPOLIA_ASP_URL, SEPOLIA_DEPLOYMENT, SEPOLIA_RELAYER, SEPOLIA_RPC, sepoliaClient } from "./sepolia";

export const PROOF_TIMEOUT_MS = 120_000;
const JOURNAL = "sepolia-transactions";

const assets = parseAbi([
  "function assets(address asset) view returns (bool enabled, uint256 minimum, uint256 vettingFeeBps, uint256 maxRelayFee)",
]);

// As in the pool's IPoolVault.sol. The SDK has them but does not export them.
export const poolEvents = parseAbi([
  "event Deposited(uint256 outputCommitment, address indexed asset, uint256 depositedValue, address indexed caller)",
  "event Ragequit(address indexed ragequitter, address indexed asset, uint256 value, uint256 commitment, uint256 nullifierHash, uint256 label)",
]);

export const sepoliaDeposits = (wallet: OpenWallet) => new Deposits(sepoliaChain(wallet), journalOf(wallet));

const journalOf = ({ storage }: OpenWallet): Journal => ({
  read: async () => (await storage.get<SentTransaction[]>(JOURNAL)) ?? [],
  write: (transactions) => storage.set(JOURNAL, transactions),
});

function sepoliaChain({ account, address }: OpenWallet): DepositChain {
  let session: Promise<PoolSession> | undefined;
  const pool = () => {
    session ??= openSession(account).catch((error: unknown) => {
      session = undefined;
      throw error;
    });
    return session;
  };

  return {
    reachable: () => tunnel.state.phase === "open",
    async readAccount() {
      const [balance, [enabled, minimum], { maxFeePerGas }, block] = await Promise.all([
        sepoliaClient.getBalance({ address }),
        sepoliaClient.readContract({
          address: SEPOLIA_DEPLOYMENT.entrypointAddress,
          abi: assets,
          functionName: "assets",
          args: [NATIVE],
        }),
        sepoliaClient.estimateFeesPerGas(),
        sepoliaClient.getBlockNumber({ cacheTime: 0 }),
      ]);
      if (!enabled) throw new Error("The pool does not take this asset");
      return { balance, minimum, maxFeePerGas, block };
    },
    async sign(call, nonceFloor) {
      try {
        const [next, gas, fees] = await Promise.all([
          sepoliaClient.getTransactionCount({ address, blockTag: "pending" }),
          sepoliaClient.estimateGas({ account: address, ...call }),
          sepoliaClient.estimateFeesPerGas(),
        ]);
        const nonce = Math.max(next, nonceFloor);
        const raw = await account.signTransaction({
          ...call,
          ...fees,
          type: "eip1559",
          chainId: sepolia.id,
          nonce,
          gas: (gas * 12n) / 10n,
        });
        return { raw, hash: keccak256(raw), nonce };
      } catch (error) {
        throw asRefusal(error) ?? error;
      }
    },
    async broadcast(raw) {
      try {
        await sepoliaClient.sendRawTransaction({ serializedTransaction: raw });
      } catch (error) {
        const refusal = asRefusal(error);
        // It has this one already, or the place is taken, perhaps by this one. The receipt will say.
        if (refusal && !/already known|nonce too low/i.test(refusal.message)) throw refusal;
        if (!refusal) throw error;
      }
    },
    async receipt(hash) {
      try {
        return readReceipt(await sepoliaClient.getTransactionReceipt({ hash }));
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError) return undefined;
        throw error;
      }
    },
    settledNonce: () => sepoliaClient.getTransactionCount({ address, blockTag: "latest" }),
    async prepareKeys() {
      const { keystoreCalldata, viewingKeyCalldata } = await (await pool()).prepareRegisterKeystore();
      return [
        ...(keystoreCalldata ? [{ purpose: "keys" as const, call: asCall(keystoreCalldata) }] : []),
        ...(viewingKeyCalldata ? [{ purpose: "viewing-key" as const, call: asCall(viewingKeyCalldata) }] : []),
      ];
    },
    async prepareDeposit(value) {
      const prepared = (await pool()).prepareDeposit({ tokenId: NATIVE, value: toHex(value) });
      // A prover whose workers are blocked never settles, so it gets a time limit.
      const { depositTx, pendingNote } = await withTimeout(prepared, PROOF_TIMEOUT_MS).catch(asProblem);
      return { call: asCall(depositTx), note: pendingNote };
    },
    async prepareTakeBack(note, deposit, onProving) {
      const prove = await readyTakeBack(note, deposit, await protocolKeysOf(account), sepoliaKeyList).catch(asProblem);
      onProving();
      const proof = await withTimeout(prove(), PROOF_TIMEOUT_MS).catch(asProblem);
      const vault = createEvmPoolVaultInteractor({
        rpcInteractor: new ViemRPCInteractor({ publicClient: sepoliaClient }),
        contractAddress: SEPOLIA_DEPLOYMENT.poolAddress,
      });
      return asCall(await vault.encodeRagequit(proof, note.tokenId));
    },
  };
}

async function openSession(account: OpenWallet["account"]): Promise<PoolSession> {
  const httpClient = new RoutedHttpClient();
  return PoolSessionBuilder.fromConfig({
    chainId: sepolia.id,
    deployment: SEPOLIA_DEPLOYMENT,
    rpcUrl: SEPOLIA_RPC,
    ownerAddress: account.address,
    protocolKeys: await protocolKeysOf(account),
    persistentStorage: { type: "memory" },
    // A deposit needs none of the pool's history, so the session starts from the current block.
    deploymentBlock: toHex(await sepoliaClient.getBlockNumber()),
  })
    .withRpcInteractor(new ViemRPCInteractor({ publicClient: sepoliaClient }))
    .withHttpClient(httpClient)
    .withRelayerInteractor(
      new RelayerInteractor({ relayers: [SEPOLIA_RELAYER], httpClient, addressSchema: AddressSchema }),
    )
    .withAspDataProvider(
      new HttpASPDataProvider({
        aspUrl: SEPOLIA_ASP_URL,
        chainId: sepolia.id,
        entrypointAddress: SEPOLIA_DEPLOYMENT.entrypointAddress,
        httpClient,
      }),
    )
    .withCircuitArtifacts(new SelfHostedCircuits(ownFile))
    .create();
}

export function asProblem(error: unknown): never {
  if (error instanceof KeysUnconfirmed) throw new ListUnconfirmed();
  throw error instanceof Error && /Proof|Witness/.test(error.name) ? new ProofFailed(error.message) : error;
}

const asCall = ({ to, data, value }: PreparedTransaction): Call => ({ to, data, value: BigInt(value) });

/** The node's own refusal, if that is what this error is. A lost connection is not one. */
export function asRefusal(error: unknown): Refused | undefined {
  if (!(error instanceof BaseError)) return undefined;
  const answer = error.walk((e) => e instanceof RpcRequestError);
  if (!(answer instanceof RpcRequestError)) return undefined;
  const lacksFunds =
    /insufficient funds/i.test(answer.details) || error.walk((e) => e instanceof InsufficientFundsError) !== null;
  // Busy, rate-limited or broken nodes answer with an error too, and may still have it.
  if (!lacksFunds && [-32603, -32005, 429].includes(answer.code)) return undefined;
  return new Refused(answer.details, lacksFunds);
}

export function readReceipt(receipt: TransactionReceipt): Receipt {
  const { status, blockNumber, gasUsed, effectiveGasPrice, logs } = receipt;
  const read: Receipt = { succeeded: status === "success", block: blockNumber, fee: gasUsed * effectiveGasPrice };
  for (const { address, data, topics } of logs) {
    if (!isAddressEqual(address, SEPOLIA_DEPLOYMENT.poolAddress)) continue;
    try {
      const { eventName, args } = decodeEventLog({ abi: poolEvents, data, topics });
      if (eventName === "Deposited") {
        return { ...read, deposited: { value: args.depositedValue, commitment: args.outputCommitment } };
      }
      return { ...read, returned: { value: args.value, commitment: args.commitment, to: args.ragequitter } };
    } catch {
      // Another of the pool's events.
    }
  }
  return read;
}

export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ProofFailed("The proof did not finish in time"));
    }, ms);
  });
  return Promise.race([work, limit]).finally(() => {
    clearTimeout(timer);
  });
}
