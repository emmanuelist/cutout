import {
  BaseError,
  encodeFunctionData,
  erc20Abi,
  InsufficientFundsError,
  isAddressEqual,
  keccak256,
  parseAbi,
  parseEventLogs,
  RpcRequestError,
  toHex,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  type Address,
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
  EvmPoolSession,
  HttpASPDataProvider,
  PoolSessionBuilder,
  PP_YIELD_TOKEN_ABI,
  PP_YIELD_TOKEN_ZAP_REDEEM_ABI,
  RelayerInteractor,
  ViemRPCInteractor,
  type EventSnapshot,
  type PrepareDepositResult,
  type PreparedTransaction,
  type YieldDeployment,
} from "../sdk";
import { coinOf, leastDeposit } from "./coins";
import { Deposits, FeeRose, ListUnconfirmed, ProofFailed, Refused, type Call, type DepositChain, type Journal, type Limit, type Receipt, type SendOffer, type SentTransaction, type TokenFacts } from "./deposits";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { historyOf, keyListOf, latestHistory } from "./networkHistory";
import { KeysUnconfirmed, readyTakeBack } from "./takeBack";
import { clientOf } from "./networkClients";
import { readRates } from "./networkRates";
import { isPoolAddress, NATIVE, type Coin, type Network, type Vault } from "./networks";
import type { Rates } from "./rates";

export const PROOF_TIMEOUT_MS = 120_000;

const assets = parseAbi([
  "function assets(address asset) view returns (bool enabled, uint256 minimum, uint256 vettingFeeBps, uint256 maxRelayFee)",
]);

// As in the pool's IPoolVault.sol. The SDK has them but does not export them.
export const poolEvents = parseAbi([
  "event Deposited(uint256 outputCommitment, address indexed asset, uint256 depositedValue, address indexed caller)",
  "event Ragequit(address indexed ragequitter, address indexed asset, uint256 value, uint256 commitment, uint256 nullifierHash, uint256 label)",
]);

// As in 0xbow's IPPRouter.sol.
const routerEvents = parseAbi([
  "event Deposited(address indexed _payer, address indexed _asset, uint256 _value, uint256 _underlyingIn, uint256 _total)",
]);

export const depositsOn = (network: Network, wallet: OpenWallet, rates: Rates) =>
  new Deposits(chainOn(network, wallet, rates), journalOf(network, wallet));

const journalOf = (network: Network, { storage }: OpenWallet): Journal => ({
  read: async () => (await storage.get<SentTransaction[]>(`${network.key}-transactions`)) ?? [],
  write: (transactions) => storage.set(`${network.key}-transactions`, transactions),
});

function chainOn(network: Network, { account, address }: OpenWallet, rates: Rates): DepositChain {
  const { deployment } = network;
  const client = clientOf(network);
  const takenByPool = (tokenId: Address) =>
    client.readContract({ address: deployment.entrypointAddress, abi: assets, functionName: "assets", args: [tokenId] });
  const holds = (token: Address) => client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [address] });
  const mayTake = (token: Address, spender: Address) =>
    client.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [address, spender] });
  let session: Promise<EvmPoolSession> | undefined;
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
      const readTokens = network.coins.flatMap((coin) => {
        const { tokenId, vault } = coin;
        if (!vault) return [];
        return [
          Promise.all([takenByPool(tokenId), holds(vault.token), holds(tokenId)]).then(([[enabled, minimum], balance, loose]) => (): TokenFacts => ({
            tokenId,
            balance,
            loose,
            ...(enabled && { minimum: leastDeposit(coin, minimum, rates.of(coin)) }),
          })),
        ];
      });
      const [balance, [enabled, minimum], { maxFeePerGas }, block, tokens] = await Promise.all([
        client.getBalance({ address }),
        takenByPool(NATIVE),
        client.estimateFeesPerGas(),
        client.getBlockNumber({ cacheTime: 0 }),
        Promise.all(readTokens),
        readRates(network, rates),
      ]);
      if (!enabled) throw new Error("The pool does not take this asset");
      return { balance, minimum, maxFeePerGas, block, tokens: tokens.map((facts) => facts()) };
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
        const read = readReceipt(receipt, network, address);
        if (!receipt.to || isPoolAddress(network, receipt.to)) return read;
        // A receipt does not say how much of the chain's own coin was paid; the chain's copy of the transaction does.
        const { to, value } = await client.getTransaction({ hash });
        return { ...read, ...(to && { paid: { to, value } }) };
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
    async prepareAllowance(value, tokenId) {
      const vault = coinOf(network, tokenId)?.vault;
      if (!vault || (await mayTake(vault.token, vault.router)) >= value) return undefined;
      return allow(vault.token, vault.router, value);
    },
    async prepareDeposit(value, tokenId) {
      const session = await pool();
      const shares = session.yieldFor(tokenId);
      const prepared = shares
        ? shares.deposit.prepareYieldDeposit({
            // Sized here, and not by the SDK: it asks for a price twice and gives up when they differ, and
            // interest moves it every second (E-031).
            value: await client.readContract({ address: tokenId, abi: PP_YIELD_TOKEN_ABI, functionName: "previewDeposit", args: [value - value / HELD_BACK] }),
            maxUnderlyingIn: value,
          })
        : session.prepareDeposit({ tokenId, value: toHex(value) });
      // A prover whose workers are blocked never settles, so it gets a time limit.
      const { depositTx, pendingNote } = await withTimeout<Pick<PrepareDepositResult, "depositTx" | "pendingNote">>(prepared, PROOF_TIMEOUT_MS).catch(asProblem);
      // The note names its coin as this app does, however the SDK wrote it.
      return { call: asCall(depositTx), note: { ...pendingNote, tokenId } };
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
    async prepareUnwrap(tokenId) {
      const { zap } = vaultIn(coinOf(network, tokenId));
      const [loose, allowed] = await Promise.all([holds(tokenId), mayTake(tokenId, zap)]);
      if (loose === 0n) return [];
      const data = encodeFunctionData({ abi: PP_YIELD_TOKEN_ZAP_REDEEM_ABI, functionName: "redeemToUnderlying", args: [loose, address] });
      return [
        ...(allowed < loose ? [{ purpose: "allow" as const, call: allow(tokenId, zap, loose) }] : []),
        { purpose: "unwrap" as const, call: { to: zap, data, value: 0n } },
      ];
    },
    async priceSend(to, amount, tokenId) {
      const coin = coinOf(network, tokenId);
      const asked = amount === "all" ? 1n : amount;
      const costs = client.estimateGas({ account: address, ...(coin?.vault ? transfer(coin.vault.token, to, asked) : { to, value: asked }) });
      // Looked at last: when the money is short, that is the reason to give.
      costs.catch(() => undefined);
      try {
        const [balance, fees, code, held] = await Promise.all([
          client.getBalance({ address }),
          client.estimateFeesPerGas(),
          client.getCode({ address: to }),
          coin?.vault && holds(coin.vault.token),
        ]);
        const runsCode = code !== undefined && code !== "0x";
        if (held === undefined) return offerOf(to, amount, balance, await costs, fees, runsCode);
        if (asked > held) throw new Refused("The balance does not cover it", true);
        return tokenOfferOf(coin, to, amount, { holds: held, balance, needed: await costs, fees, runsCode });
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

// What a deposit keeps back of the amount it was given, one part in this many. Interest makes shares
// dearer every second until it is mined, and the router takes no more than the amount.
const HELD_BACK = 100_000n;

const allow = (token: Address, spender: Address, value: bigint): Call => ({
  to: token,
  data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, value] }),
  value: 0n,
});
const transfer = (token: Address, to: Address, value: bigint): Call => ({
  to: token,
  data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, value] }),
  value: 0n,
});

function vaultIn(coin: Coin | undefined): Vault {
  if (!coin?.vault) throw new Error("The pool holds this coin as it is");
  return coin.vault;
}

/** The figures for a payment, from what the chain says now. */
export function offerOf(to: Hex, amount: bigint | "all", balance: bigint, needed: bigint, fees: Fees, runsCode: boolean): SendOffer {
  const { maxFeePerGas, maxPriorityFeePerGas } = fees;
  const gas = withRoom(needed, runsCode);
  const maxFee = gas * maxFeePerGas;
  const value = amount === "all" ? balance - maxFee : amount;
  if (value <= 0n || value + maxFee > balance) throw new Refused("The balance does not cover it", true);
  return {
    call: { to, data: "0x", value, limit: { gas, maxFeePerGas, maxPriorityFeePerGas } },
    to,
    amount: value,
    tokenId: NATIVE,
    maxFee,
    leaves: balance - value - maxFee,
    runsCode,
  };
}

type TokenPayment = { holds: bigint; balance: bigint; needed: bigint; fees: Fees; runsCode: boolean };

/** The same for a coin with a contract of its own. The fee is still paid in the chain's own coin. */
export function tokenOfferOf(coin: Coin | undefined, to: Hex, amount: bigint | "all", { holds, balance, needed, fees, runsCode }: TokenPayment): SendOffer {
  const { maxFeePerGas, maxPriorityFeePerGas } = fees;
  const gas = withRoom(needed, true);
  const maxFee = gas * maxFeePerGas;
  const value = amount === "all" ? holds : amount;
  if (value <= 0n || value > holds || maxFee > balance) throw new Refused("The balance does not cover it", true);
  return {
    call: { ...transfer(vaultIn(coin).token, to, value), limit: { gas, maxFeePerGas, maxPriorityFeePerGas } },
    to,
    amount: value,
    tokenId: coin?.tokenId ?? NATIVE,
    maxFee,
    leaves: holds - value,
    runsCode,
  };
}

// The agreed fee has room for the price to rise while it crosses the mixnet. Once half of that room
// or more is gone, the payment could sit unmined and hold up everything after it.
export const feeRose = (agreed: Fees, now: Fees) => now.maxFeePerGas > agreed.maxFeePerGas * 2n;

/** The SDK names its fields after USDC, the first coin its vault was made for. */
const yieldsOf = ({ coins }: Network): YieldDeployment[] =>
  coins.flatMap(({ name, tokenId, vault }) =>
    vault
      ? [{ ppRouter: vault.router, zap: vault.zap, ppUSDC: tokenId, ppUSDCDecimals: 18, underlying: vault.token, underlyingDecimals: 18, underlyingSymbol: name }]
      : [],
  );

async function openSession(network: Network, account: OpenWallet["account"]): Promise<EvmPoolSession> {
  const { deployment, relayer } = network;
  const client = clientOf(network);
  const httpClient = new RoutedHttpClient();
  const session = await PoolSessionBuilder.fromConfig({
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
    .withYieldDeployments(yieldsOf(network))
    .create();
  if (!(session instanceof EvmPoolSession)) throw new Error("The SDK opened another kind of session");
  return session;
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

/** What a transaction of this wallet's did, from the events of the contracts it went to. */
export function readReceipt(receipt: TransactionReceipt, network: Pick<Network, "deployment" | "coins">, own: Address): Receipt {
  const { status, blockNumber, gasUsed, effectiveGasPrice, to } = receipt;
  const read: Receipt = { succeeded: status === "success", block: blockNumber, fee: gasUsed * effectiveGasPrice };
  const logsOf = (contract: Address) => receipt.logs.filter(({ address }) => isAddressEqual(address, contract));

  const [recorded] = parseEventLogs({ abi: poolEvents, logs: logsOf(network.deployment.poolAddress) });
  if (recorded?.eventName === "Deposited") {
    const { depositedValue: value, outputCommitment: commitment, asset } = recorded.args;
    const vault = coinOf(network, asset)?.vault;
    const [taken] = vault ? parseEventLogs({ abi: routerEvents, logs: logsOf(vault.router) }) : [];
    return { ...read, deposited: { value, commitment, ...(taken && { paid: taken.args._underlyingIn }) } };
  }
  if (recorded) {
    const { value, commitment, ragequitter } = recorded.args;
    return { ...read, returned: { value, commitment, to: ragequitter } };
  }
  for (const { tokenId, vault } of network.coins) {
    if (!vault || !to) continue;
    // Paid to somebody through the token itself, or to us for the shares we gave the zap.
    const side = isAddressEqual(to, vault.token) ? "from" : isAddressEqual(to, vault.zap) ? "to" : undefined;
    const transfers = parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: logsOf(vault.token) });
    const paid = side && transfers.find(({ args }) => isAddressEqual(args[side], own));
    if (paid) return { ...read, paid: { to: paid.args.to, value: paid.args.value, tokenId } };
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
