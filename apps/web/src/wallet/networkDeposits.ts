import {
  BaseError,
  decodeEventLog,
  InsufficientFundsError,
  isAddressEqual,
  keccak256,
  parseAbi,
  RpcRequestError,
  toHex,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  type Hex,
  type TransactionReceipt,
} from "viem";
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
  type EventSnapshot,
  type PoolSession,
  type PreparedTransaction,
} from "../sdk";
import { Deposits, FeeRose, ListUnconfirmed, ProofFailed, Refused, type Call, type DepositChain, type Journal, type Limit, type Receipt, type SendOffer, type SentTransaction } from "./deposits";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { historyOf, keyListOf, latestHistory } from "./networkHistory";
import { KeysUnconfirmed, readyTakeBack } from "./takeBack";
import { clientOf } from "./networkClients";
import { isPoolAddress, NATIVE, type Network } from "./networks";

export const PROOF_TIMEOUT_MS = 120_000;

const assets = parseAbi([
  "function assets(address asset) view returns (bool enabled, uint256 minimum, uint256 vettingFeeBps, uint256 maxRelayFee)",
]);

// As in the pool's IPoolVault.sol. The SDK has them but does not export them.
export const poolEvents = parseAbi([
  "event Deposited(uint256 outputCommitment, address indexed asset, uint256 depositedValue, address indexed caller)",
  "event Ragequit(address indexed ragequitter, address indexed asset, uint256 value, uint256 commitment, uint256 nullifierHash, uint256 label)",
]);

export const depositsOn = (network: Network, wallet: OpenWallet) => new Deposits(chainOn(network, wallet), journalOf(network, wallet));

const journalOf = (network: Network, { storage }: OpenWallet): Journal => ({
  read: async () => (await storage.get<SentTransaction[]>(`${network.key}-transactions`)) ?? [],
  write: (transactions) => storage.set(`${network.key}-transactions`, transactions),
});

function chainOn(network: Network, { account, address }: OpenWallet): DepositChain {
  const { deployment } = network;
  const client = clientOf(network);
  let session: Promise<PoolSession> | undefined;
  const pool = () => {
    session ??= openSession(network, account).catch((error: unknown) => {
      session = undefined;
      throw error;
    });
    return session;
  };

  return {
    reachable: () => tunnel.state.phase === "open",
    async readAccount() {
      const [balance, [enabled, minimum], { maxFeePerGas }, block] = await Promise.all([
        client.getBalance({ address }),
        client.readContract({
          address: deployment.entrypointAddress,
          abi: assets,
          functionName: "assets",
          args: [NATIVE],
        }),
        client.estimateFeesPerGas(),
        client.getBlockNumber({ cacheTime: 0 }),
      ]);
      if (!enabled) throw new Error("The pool does not take this asset");
      return { balance, minimum, maxFeePerGas, block };
    },
    async sign({ limit, ...call }, nonceFloor) {
      try {
        const [next, gas, fees] = await Promise.all([
          client.getTransactionCount({ address, blockTag: "pending" }),
          limit?.gas ?? client.estimateGas({ account: address, ...call }).then((gas) => withRoom(gas, true)),
          client.estimateFeesPerGas(),
        ]);
        if (limit && feeRose(limit, fees)) throw new FeeRose();
        const nonce = Math.max(next, nonceFloor);
        const raw = await account.signTransaction({
          ...call,
          ...fees,
          ...limit,
          type: "eip1559",
          chainId: network.id,
          nonce,
          gas,
        });
        return { raw, hash: keccak256(raw), nonce };
      } catch (error) {
        throw asRefusal(error) ?? error;
      }
    },
    async broadcast(raw) {
      try {
        await client.sendRawTransaction({ serializedTransaction: raw });
      } catch (error) {
        const refusal = asRefusal(error);
        // It has this one already, or the place is taken, perhaps by this one. The receipt will say.
        if (refusal && !/already known|nonce too low/i.test(refusal.message)) throw refusal;
        if (!refusal) throw error;
      }
    },
    async receipt(hash) {
      try {
        const receipt = await client.getTransactionReceipt({ hash });
        if (!receipt.to || isPoolAddress(network, receipt.to)) return readReceipt(receipt, deployment.poolAddress);
        // A receipt does not say how much was paid; the chain's copy of the transaction does.
        const { to, value } = await client.getTransaction({ hash });
        return { ...readReceipt(receipt, deployment.poolAddress), ...(to && { paid: { to, value } }) };
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError) return undefined;
        throw error;
      }
    },
    async minedIn(hash) {
      const tx = await client.getTransaction({ hash }).catch((error: unknown) => {
        if (error instanceof TransactionNotFoundError) return undefined;
        throw error;
      });
      if (!tx) return undefined;
      // Null while it waits to be mined, which viem's types leave out.
      const block = tx.blockNumber as bigint | null;
      if (block === null) throw new Error("It is not in a block yet");
      return block;
    },
    async poolRecord(hash, block) {
      const recent = await latestHistory(network);
      return recordIn(BigInt(recent.snapshotBlockNumber) < block ? await historyOf(network).download() : recent, hash, block);
    },
    settledNonce: () => client.getTransactionCount({ address, blockTag: "latest" }),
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
      const prove = await readyTakeBack(note, deposit, await protocolKeysOf(account), keyListOf(network)).catch(asProblem);
      onProving();
      const proof = await withTimeout(prove(), PROOF_TIMEOUT_MS).catch(asProblem);
      const vault = createEvmPoolVaultInteractor({
        rpcInteractor: new ViemRPCInteractor({ publicClient: client }),
        contractAddress: deployment.poolAddress,
      });
      return asCall(await vault.encodeRagequit(proof, note.tokenId));
    },
    async priceSend(to, amount) {
      try {
        const [balance, needed, fees, code] = await Promise.all([
          client.getBalance({ address }),
          client.estimateGas({ account: address, to, value: amount === "all" ? 1n : amount }),
          client.estimateFeesPerGas(),
          client.getCode({ address: to }),
        ]);
        return offerOf(to, amount, balance, needed, fees, code !== undefined && code !== "0x");
      } catch (error) {
        throw asRefusal(error) ?? error;
      }
    },
  };
}

type Fees = Omit<Limit, "gas">;
// Paying an address with no code runs nothing, so the estimate is exact and room on top would only
// leave money behind. Code can take another path when it runs for real. What a plain payment costs is
// not fixed: on Sepolia it was 21,000 gas to a used address and 204,600 to a new one; BNB Chain
// estimated 21,000 for both (2026-12-20).
const withRoom = (gas: bigint, runsCode: boolean) => (runsCode ? (gas * 12n) / 10n : gas);

/** The figures for a payment, from what the chain says now. */
export function offerOf(to: Hex, amount: bigint | "all", balance: bigint, needed: bigint, fees: Fees, runsCode: boolean): SendOffer {
  const { maxFeePerGas, maxPriorityFeePerGas } = fees;
  const gas = withRoom(needed, runsCode);
  const maxFee = gas * maxFeePerGas;
  const value = amount === "all" ? balance - maxFee : amount;
  if (value <= 0n || value + maxFee > balance) throw new Refused("The balance does not cover it", true);
  return {
    call: { to, data: "0x", value, limit: { gas, maxFeePerGas, maxPriorityFeePerGas } },
    maxFee,
    leaves: balance - value - maxFee,
    runsCode,
  };
}

// The agreed fee has room for the price to rise while it crosses the mixnet. Once half of that room
// or more is gone, the payment could sit unmined and hold up everything after it.
export const feeRose = (agreed: Fees, now: Fees) => now.maxFeePerGas > agreed.maxFeePerGas * 2n;

async function openSession(network: Network, account: OpenWallet["account"]): Promise<PoolSession> {
  const { deployment, relayer } = network;
  const client = clientOf(network);
  const httpClient = new RoutedHttpClient();
  return PoolSessionBuilder.fromConfig({
    chainId: network.id,
    deployment,
    rpcUrl: network.rpc,
    ownerAddress: account.address,
    protocolKeys: await protocolKeysOf(account),
    persistentStorage: { type: "memory" },
    // A deposit needs none of the pool's history, so the session starts from the current block.
    deploymentBlock: toHex(await client.getBlockNumber()),
  })
    .withRpcInteractor(new ViemRPCInteractor({ publicClient: client }))
    .withHttpClient(httpClient)
    .withRelayerInteractor(
      new RelayerInteractor({ relayers: [relayer], httpClient, addressSchema: AddressSchema }),
    )
    .withAspDataProvider(
      new HttpASPDataProvider({
        aspUrl: network.aspUrl,
        chainId: network.id,
        entrypointAddress: deployment.entrypointAddress,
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
    // Nodes word it differently: "insufficient funds for gas", or "EVM error: OutOfFunds" from the free RPCs.
    /insufficient funds|out ?of ?funds/i.test(answer.details) || error.walk((e) => e instanceof InsufficientFundsError) !== null;
  // Busy, rate-limited or broken nodes answer with an error too, and may still have it.
  if (!lacksFunds && [-32603, -32005, 429].includes(answer.code)) return undefined;
  return new Refused(answer.details, lacksFunds);
}

/** A row that is missing or unreadable is not a "no", so only a whole record can say that nothing happened. */
export function recordIn(
  { snapshotBlockNumber, deposits, ragequits, drops }: Pick<EventSnapshot, "snapshotBlockNumber" | "deposits" | "ragequits" | "drops">,
  hash: Hex,
  block: bigint,
): Omit<Receipt, "block" | "fee"> {
  const ours = ({ txHash }: { txHash: Hex | null }) => txHash?.toLowerCase() === hash.toLowerCase();
  const made = deposits.find(ours);
  if (made?.depositedValue) {
    return { succeeded: true, deposited: { value: BigInt(made.depositedValue), commitment: BigInt(made.outputCommitment) } };
  }
  const back = ragequits.find(ours);
  if (back?.withdrawnValue && back.ragequitter) {
    return { succeeded: true, returned: { value: BigInt(back.withdrawnValue), commitment: BigInt(back.commitment), to: back.ragequitter } };
  }
  if (BigInt(snapshotBlockNumber) < block) throw new Error("The pool's record does not reach that block yet");
  if (made || back || drops?.deposits || drops?.ragequits || [...deposits, ...ragequits].some(({ txHash }) => !txHash)) {
    throw new Error("The pool's record is incomplete");
  }
  return { succeeded: false };
}

export function readReceipt(receipt: TransactionReceipt, poolAddress: Hex): Receipt {
  const { status, blockNumber, gasUsed, effectiveGasPrice, logs } = receipt;
  const read: Receipt = { succeeded: status === "success", block: blockNumber, fee: gasUsed * effectiveGasPrice };
  for (const { address, data, topics } of logs) {
    if (!isAddressEqual(address, poolAddress)) continue;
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
