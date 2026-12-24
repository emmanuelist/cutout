import { isAddressEqual, parseAbi, toHex, type Address } from "viem";
import type { HDAccount } from "viem/accounts";
import { RoutedHttpClient } from "../net/sdkHttpClient";
import { tunnel } from "../net/tunnel";
import { SnapshotUnreadable } from "../pool/trees";
import {
  AddressSchema,
  assertDecodedPayoutRoutingMatchesQuote,
  assertFeeCommitmentLive,
  buildSetAuthPolicyTypedData,
  EvmPayoutRoutingCodec,
  HTTPResponseError,
  NoteComputationService,
  CryptoService,
  PoseidonHashService,
  RelayerInteractor,
  type EventSnapshot,
  type Hex,
  type IHTTPClient,
  type PendingNote,
  type RelayedRegistrationFields,
  type TransferRelayerQuote,
  type WithdrawalRelayerQuote,
} from "../sdk";
import { NotConfirmed, type Approvals } from "./approvals";
import { arrives, coinOf, unitsFor } from "./coins";
import { ListUnconfirmed } from "./deposits";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { linkSecrets } from "./linkSecrets";
import { latestApprovedRoot } from "./networkApprovals";
import { asProblem, PROOF_TIMEOUT_MS, withTimeout } from "./networkDeposits";
import { historyOf } from "./networkHistory";
import { clientOf } from "./networkClients";
import { readRates } from "./networkRates";
import type { Coin, Network } from "./networks";
import type { PaymentLink } from "./paymentLink";
import type { Rates } from "./rates";
import { NoteMissing, readyWithdrawal, type Ready } from "./withdraw";
import {
  NotApproved,
  NotSent,
  RelayRefused,
  Unregistered,
  Withdrawals,
  type Prepared,
  type Price,
  type Spend,
  type Target,
  type Withdrawal,
  type WithdrawalChain,
  type WithdrawalJournal,
} from "./withdrawals";

const reads = parseAbi([
  "function rootHistorySize() view returns (uint32)",
  "function roots(uint256 index) view returns (uint256)",
  "function currentRoot() view returns (uint256)",
]);
// As in IPoolVault.sol, IPrivacyPoolRelay.sol and IPPRouter.sol.
export const withdrawalEvents = parseAbi([
  "event Transacted(uint256[] outputCommitments, uint256[] nullifierHashes, address indexed asset, uint256 withdrawnValue, address indexed caller)",
  "event Relayed(address indexed _asset, address indexed _recipient, uint256 _recipientAmount, address indexed _feeRecipient, uint256 _fee, uint256 _gasFunding)",
  "event WithdrawnToUnderlying(address indexed _asset, address indexed _underlying, address indexed _recipient, uint256 _sharesOut, uint256 _underlyingToRecipient, address _feeRecipient, uint256 _feeShares, uint256 _underlyingFee, uint256 _gasFunding)",
]);

export const withdrawalsOn = (network: Network, wallet: OpenWallet, approvals: Approvals, rates: Rates) =>
  new Withdrawals(withdrawalChain(network, wallet, approvals, rates), journalOf(network, wallet));

const journalOf = (network: Network, { storage }: OpenWallet): WithdrawalJournal => ({
  read: async () => (await storage.get<Withdrawal[]>(`${network.key}-withdrawals`)) ?? [],
  write: (all) => storage.set(`${network.key}-withdrawals`, all),
});

/**
 * The RPC already knows this wallet's address from reading its balance. So no question here holds
 * our note, its coin, our root, our nullifier or the withdrawal's hash: each one is the same for
 * everybody, and the answers are searched on this device.
 */
function withdrawalChain(network: Network, { account }: OpenWallet, approvals: Approvals, rates: Rates): WithdrawalChain {
  const { deployment, relayer } = network;
  const rpc = clientOf(network);
  const history = historyOf(network);
  return {
    reachable: () => tunnel.state.phase === "open",
    async prepare(note, onStep) {
      const coin = coinOf(network, note.tokenId);
      if (!coin) throw new Error("This app does not know the note's coin");
      onStep("approval");
      const list = await approvals.confirmedList().catch((error: unknown) => {
        throw error instanceof NotConfirmed ? new ListUnconfirmed() : error;
      });
      if (!list.labels.has(await approvals.labelOf(note))) throw new NotApproved();
      onStep("history");
      const keys = await protocolKeysOf(account);
      for (const source of [() => history.saved().catch(() => undefined), () => history.download()]) {
        const history = await source();
        if (!history) continue;
        const ready = await readyWithdrawal(note, keys, history, list.inOrder).catch((error: unknown) => {
          if (error instanceof NoteMissing || error instanceof SnapshotUnreadable) return undefined;
          throw error;
        });
        if (!ready) continue;
        const [known] = await Promise.all([knownToPool(network, ready), readRates(network, rates)]);
        if (!known) continue;
        if (mustRegisterItself(network, ready.registers)) throw new Unregistered();
        return prepared(network, account, note, ready, coin, rates.of(coin));
      }
      throw new ListUnconfirmed();
    },
    madeLink: async ({ paymentId }) => (await linkSecrets(account, network.id)).made(paymentId),
    async head() {
      const { number, timestamp } = await rpc.getBlock();
      return { block: number, time: Number(timestamp) };
    },
    async spendsSince(from) {
      const { number, timestamp } = await rpc.getBlock();
      // The free RPC answers for at most 10,000 blocks of logs. Older ones come from 0xbow's history.
      if (number - from > network.logRange) {
        const snapshot = await history.download();
        return { spends: spendsInHistory(snapshot), until: Date.parse(snapshot.generatedAt) / 1000 };
      }
      const logs = await rpc.getLogs({
        address: [deployment.poolAddress, relayer.processorAddress, ...network.coins.flatMap(({ vault }) => (vault ? [vault.router] : []))],
        events: withdrawalEvents,
        strict: true,
        fromBlock: from,
        toBlock: number,
      });
      return { spends: spendsInLogs(logs), until: Number(timestamp) };
    },
  };
}

/** Reads every root the pool accepts, rather than asking about ours. */
async function knownToPool(network: Network, { roots }: Ready): Promise<boolean> {
  const { deployment } = network;
  const rpc = clientOf(network);
  const { poolAddress, keystoreAddress } = deployment;
  const size = await rpc.readContract({ address: poolAddress, abi: reads, functionName: "rootHistorySize" });
  const [keystore, ...known] = await Promise.all([
    rpc.readContract({ address: keystoreAddress, abi: reads, functionName: "currentRoot" }),
    ...Array.from({ length: size }, (_, index) =>
      rpc.readContract({ address: poolAddress, abi: reads, functionName: "roots", args: [BigInt(index)] }),
    ),
  ]);
  return roots.state !== 0n && known.includes(roots.state) && keystore === roots.keystore;
}

function prepared(network: Network, account: HDAccount, note: PendingNote, ready: Ready, coin: Coin, rate: bigint | undefined): Prepared {
  const { relayer } = network;
  return {
    registers: ready.registers,
    unitsFor: (amount) => unitsFor(coin, amount, rate),
    arrives: (units) => arrives(coin, units, rate),
    estimate: async (units, target) =>
      typeof target === "string" ? BigInt((await quoteFor(units, target)).feeAmount) : checkTransferQuote(await transferQuote(), note.tokenId),
    async price(units, target: Target, amount): Promise<Price> {
      if (typeof target !== "string") return paymentPrice(units, target);
      const quote = await quoteFor(units, target);
      const params = { processor: paidOutBy(network, coin, ready.registers), data: quote.feeCommitment.data };
      return {
        fee: BigInt(quote.feeAmount),
        total: BigInt(quote.amountSent),
        prove: () => withTimeout(ready.prove({ total: BigInt(quote.amountSent), params }), PROOF_TIMEOUT_MS).catch(asProblem),
        relay: async (proven) => {
          const handed = { signedFeeCommitment: quote.feeCommitment, proof: proven.proof, noteData: proven.noteData, inputNullifierNumber: 1, outputCommitmentNumber: 1 };
          if (!ready.registers) {
            // The router turns the shares into the coin on the way, and undoes it all if less than this would arrive.
            const router = coin.vault && { processorAddress: coin.vault.router, minUnderlyingOut: toHex(amount) };
            return handOver(network, (through) => through.relayWithdrawal(relayer, { ...handed, ...router }));
          }
          // The chain's clock, not this device's, decides when the signature runs out.
          const { timestamp } = await clientOf(network).getBlock().catch((error: unknown) => {
            throw new NotSent("The chain did not answer", { cause: error });
          });
          const registration = await registrationOf(network, account, timestamp);
          return handOver(network, (through) => through.relayRegisterAndWithdrawal(relayer, { ...handed, registration }));
        },
      };
    },
    current: async () => (await latestApprovedRoot(network)) === ready.roots.approved && (await knownToPool(network, ready)),
  };

  // A payment calls the pool itself, so the relayer's own address is the one the proof must name (PoolSessionTransfer.ts).
  async function paymentPrice(units: bigint, link: PaymentLink): Promise<Price> {
    const quote = await transferQuote();
    const fee = checkTransferQuote(quote, note.tokenId);
    const params = { processor: relayer.address, data: quote.feeCommitment.data };
    return {
      fee,
      total: fee,
      prove: () => withTimeout(ready.prove({ total: fee, params, pays: { ...link, amount: units } }), PROOF_TIMEOUT_MS).catch(asProblem),
      relay: ({ proof, noteData }) =>
        handOver(network, (through) =>
          through.relayTransfer(relayer, { signedFeeCommitment: quote.feeCommitment, proof, noteData, inputNullifierNumber: 1, outputCommitmentNumber: 2 }),
        ),
    };
  }

  function transferQuote(): Promise<TransferRelayerQuote> {
    const { client, refusal } = watched();
    return relayerThrough(relayer, client)
      .getTransferQuote(relayer, { asset: note.tokenId, commit: true, inputs: 1, outputs: 2 })
      .catch((error: unknown) => {
        throw refusal() ?? error;
      });
  }

  async function quoteFor(units: bigint, recipient: Address): Promise<WithdrawalRelayerQuote> {
    const { client, refusal } = watched();
    const quote = await relayerThrough(relayer, client)
      .getWithdrawalQuote(relayer, {
        asset: note.tokenId,
        commit: true,
        recipient,
        extraGas: false,
        amount: units.toString(),
        inputs: 1,
        outputs: 1,
      })
      .catch((error: unknown) => {
        throw refusal() ?? error;
      });
    checkQuote(quote, units, recipient, note.tokenId);
    return quote;
  }
}

/** Where the relayer cannot make a new wallet known to the pool, only the wallet's own address can. */
export const mustRegisterItself = ({ relayer }: Network, isNew: boolean): boolean => isNew && !relayer.registers;

/** The contract that takes the money out of the pool. The proof names it, so that no other can. */
export const paidOutBy = ({ relayer }: Network, { vault }: Coin, registers: boolean): Address =>
  vault && !registers ? vault.router : relayer.processorAddress;

/** The proof signs whatever the relayer wrote into its price, so every part of it is checked first. */
export function checkQuote(quote: WithdrawalRelayerQuote, units: bigint, recipient: Address, tokenId: Address) {
  const { feeCommitment } = quote;
  const fee = BigInt(quote.feeAmount);
  assertFeeCommitmentLive(feeCommitment.expiration);
  assertDecodedPayoutRoutingMatchesQuote(new EvmPayoutRoutingCodec().decode(feeCommitment.data), recipient, fee, {
    requested: false,
  });
  if (fee < 0n || BigInt(quote.amountSent) !== units + fee || !isAddressEqual(feeCommitment.asset, tokenId)) {
    throw new Error("The relayer's price is not for this withdrawal");
  }
}

/** What the relayer may take for a payment. It is all that leaves the pool. */
export function checkTransferQuote({ feeAmount, feeCommitment }: TransferRelayerQuote, tokenId: Address): bigint {
  const fee = BigInt(feeAmount);
  assertFeeCommitmentLive(feeCommitment.expiration);
  if (fee <= 0n || BigInt(feeCommitment.feeAmount) !== fee || !isAddressEqual(feeCommitment.asset, tokenId)) {
    throw new Error("The relayer's price is not for this payment");
  }
  return fee;
}

const REGISTER_WITHIN_S = 1_800n;

/** Lets the relayer register this wallet's pool key in the same transaction, so it needs no coins of its own. */
export async function registrationOf(network: Network, account: HDAccount, now: bigint): Promise<RelayedRegistrationFields> {
  const [hashService, keys] = await Promise.all([PoseidonHashService.create(), protocolKeysOf(account)]);
  const fields = {
    account: account.address,
    authDigest: new NoteComputationService({ hashService, cryptoService: new CryptoService() }).computeAuthDigest(keys.privateRevocableKey),
    nullifyingKeyHash: hashService.hash([keys.privateNullifyingKey]),
    deadline: toHex(now + REGISTER_WITHIN_S),
  };
  const typed = buildSetAuthPolicyTypedData({ ...fields, chainId: network.id, keystoreAddress: network.deployment.keystoreAddress });
  const signature = await account.signTypedData(typed as Parameters<HDAccount["signTypedData"]>[0]);
  return { ...fields, signature };
}

async function handOver({ relayer }: Network, send: (through: RelayerInteractor) => Promise<Hex>): Promise<void> {
  const { client, refusal, posted } = watched();
  try {
    if (tunnel.state.phase !== "open") throw new NotSent();
    // The answer holds the transaction's hash. It is not used: asking the RPC about it would name it.
    await send(relayerThrough(relayer, client));
  } catch (error) {
    if (!posted()) throw new NotSent("The price ran out first", { cause: error });
    throw refusal() ?? error;
  }
}

const relayerThrough = (relayer: Network["relayer"], httpClient: IHTTPClient) =>
  new RelayerInteractor({ relayers: [relayer], httpClient, addressSchema: AddressSchema });

/** The SDK reports a lost answer and a refusal as the same error. This remembers which it was. */
export function watched(inner: IHTTPClient = new RoutedHttpClient()) {
  let refused: RelayRefused | undefined;
  let posts = 0;
  const client: IHTTPClient = {
    get: (url, options) => inner.get(url, options),
    getBinary: (url, options) => inner.getBinary(url, options),
    async post(url, body, options) {
      posts += 1;
      try {
        return await inner.post(url, body, options);
      } catch (error) {
        // Only a 4xx is a "no", and a 408 is a lost request. A broken server may have passed the withdrawal on before it broke.
        if (error instanceof HTTPResponseError && error.status >= 400 && error.status < 500 && error.status !== 408) {
          refused = new RelayRefused(`The relayer answered ${String(error.status)}`);
        }
        throw error;
      }
    },
  };
  return { client, refusal: () => refused, posted: () => posts > 0 };
}

type Log = { transactionHash: Hex; blockNumber: bigint } & (
  | { eventName: "Transacted"; args: { outputCommitments: readonly bigint[]; nullifierHashes: readonly bigint[]; withdrawnValue: bigint } }
  | { eventName: "Relayed"; args: { _recipient: Address; _recipientAmount: bigint; _fee: bigint } }
  | { eventName: "WithdrawnToUnderlying"; args: { _recipient: Address; _sharesOut: bigint; _underlyingToRecipient: bigint; _feeShares: bigint } }
);

/** What a relay contract or the router says it paid, and how much it took out of the pool for that. */
function payoutIn(log: Log): { taken: bigint; paid: { to: Hex; received: Hex; fee: Hex } } | undefined {
  if (log.eventName === "Transacted") return undefined;
  const { _recipient: to } = log.args;
  if (log.eventName === "Relayed") {
    const { _recipientAmount: received, _fee: fee } = log.args;
    return { taken: received + fee, paid: { to, received: toHex(received), fee: toHex(fee) } };
  }
  const { _sharesOut: taken, _underlyingToRecipient: received, _feeShares: fee } = log.args;
  return { taken, paid: { to, received: toHex(received), fee: toHex(fee) } };
}

export function spendsInLogs(logs: readonly Log[]): Spend[] {
  return logs.flatMap((log) => {
    if (log.eventName !== "Transacted") return [];
    const { outputCommitments, nullifierHashes, withdrawnValue } = log.args;
    // One transaction can carry several withdrawals; only a lone payment is surely this one's.
    const payouts = logs.flatMap((other) => (other.transactionHash === log.transactionHash ? (payoutIn(other) ?? []) : []));
    const [payout] = payouts;
    const withdrawn = {
      hash: log.transactionHash,
      block: toHex(log.blockNumber),
      total: toHex(withdrawnValue),
      ...(payouts.length === 1 && payout?.taken === withdrawnValue && { paid: payout.paid }),
    };
    return nullifierHashes.map((nullifier) => ({ nullifier, outputs: outputCommitments, withdrawn }));
  });
}

export function spendsInHistory({ transacts }: Pick<EventSnapshot, "transacts">): Spend[] {
  return transacts.flatMap(({ txHash, blockNumber, withdrawnValue, outputCommitments, nullifierHashes }) => {
    if (!txHash || !blockNumber || !withdrawnValue) return [];
    const withdrawn = { hash: txHash, block: blockNumber, total: withdrawnValue };
    return nullifierHashes.map((one) => ({ nullifier: BigInt(one), outputs: outputCommitments.map(BigInt), withdrawn }));
  });
}
