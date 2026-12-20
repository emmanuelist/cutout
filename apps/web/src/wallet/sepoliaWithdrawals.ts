import { isAddressEqual, parseAbi, toHex, type Address } from "viem";
import { RoutedHttpClient } from "../net/sdkHttpClient";
import { tunnel } from "../net/tunnel";
import { SnapshotUnreadable } from "../pool/trees";
import {
  AddressSchema,
  assertDecodedPayoutRoutingMatchesQuote,
  assertFeeCommitmentLive,
  EvmPayoutRoutingCodec,
  HTTPResponseError,
  RelayerInteractor,
  type EventSnapshot,
  type Hex,
  type IHTTPClient,
  type PendingNote,
  type WithdrawalRelayerQuote,
} from "../sdk";
import { NotConfirmed, type Approvals } from "./approvals";
import { ListUnconfirmed } from "./deposits";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { NATIVE, SEPOLIA_DEPLOYMENT, SEPOLIA_RELAYER, sepoliaClient } from "./sepolia";
import { latestApprovedRoot } from "./sepoliaApprovals";
import { asProblem, PROOF_TIMEOUT_MS, withTimeout } from "./sepoliaDeposits";
import { sepoliaHistory } from "./sepoliaKeyList";
import { NoteMissing, readyWithdrawal, type Proven, type Ready } from "./withdraw";
import {
  NotApproved,
  NotSent,
  RelayRefused,
  Withdrawals,
  type Prepared,
  type Price,
  type Spend,
  type Withdrawal,
  type WithdrawalChain,
  type WithdrawalJournal,
} from "./withdrawals";

const JOURNAL = "sepolia-withdrawals";
// The free RPC answers for at most 10,000 blocks of logs. Older ones come from 0xbow's history.
const LOG_RANGE = 9_000n;

const reads = parseAbi([
  "function rootHistorySize() view returns (uint32)",
  "function roots(uint256 index) view returns (uint256)",
  "function currentRoot() view returns (uint256)",
]);
// As in IPoolVault.sol and IPrivacyPoolRelay.sol.
export const withdrawalEvents = parseAbi([
  "event Transacted(uint256[] outputCommitments, uint256[] nullifierHashes, address indexed asset, uint256 withdrawnValue, address indexed caller)",
  "event Relayed(address indexed _asset, address indexed _recipient, uint256 _recipientAmount, address indexed _feeRecipient, uint256 _fee, uint256 _gasFunding)",
]);

export const sepoliaWithdrawals = (wallet: OpenWallet, approvals: Approvals) =>
  new Withdrawals(withdrawalChain(wallet, approvals), journalOf(wallet));

const journalOf = ({ storage }: OpenWallet): WithdrawalJournal => ({
  read: async () => (await storage.get<Withdrawal[]>(JOURNAL)) ?? [],
  write: (all) => storage.set(JOURNAL, all),
});

/**
 * The RPC already knows this wallet's address from reading its balance. So no question here holds
 * our note, our root, our nullifier or the withdrawal's hash: each one is the same for everybody,
 * and the answers are searched on this device.
 */
function withdrawalChain({ account }: OpenWallet, approvals: Approvals): WithdrawalChain {
  return {
    reachable: () => tunnel.state.phase === "open",
    async prepare(note, onStep) {
      onStep("approval");
      const list = await approvals.confirmedList().catch((error: unknown) => {
        throw error instanceof NotConfirmed ? new ListUnconfirmed() : error;
      });
      if (!list.labels.has(await approvals.labelOf(note))) throw new NotApproved();
      onStep("history");
      const keys = await protocolKeysOf(account);
      for (const source of [() => sepoliaHistory.saved().catch(() => undefined), () => sepoliaHistory.download()]) {
        const history = await source();
        if (!history) continue;
        const ready = await readyWithdrawal(note, keys, history, list.inOrder).catch((error: unknown) => {
          if (error instanceof NoteMissing || error instanceof SnapshotUnreadable) return undefined;
          throw error;
        });
        if (ready && (await knownToPool(ready))) return prepared(note, ready);
      }
      throw new ListUnconfirmed();
    },
    async head() {
      const { number, timestamp } = await sepoliaClient.getBlock();
      return { block: number, time: Number(timestamp) };
    },
    async spendsSince(from) {
      const { number, timestamp } = await sepoliaClient.getBlock();
      if (number - from > LOG_RANGE) {
        const history = await sepoliaHistory.download();
        return { spends: spendsInHistory(history), until: Date.parse(history.generatedAt) / 1000 };
      }
      const logs = await sepoliaClient.getLogs({
        address: [SEPOLIA_DEPLOYMENT.poolAddress, SEPOLIA_RELAYER.processorAddress],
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
async function knownToPool({ roots }: Ready): Promise<boolean> {
  const { poolAddress, keystoreAddress } = SEPOLIA_DEPLOYMENT;
  const size = await sepoliaClient.readContract({ address: poolAddress, abi: reads, functionName: "rootHistorySize" });
  const [keystore, ...known] = await Promise.all([
    sepoliaClient.readContract({ address: keystoreAddress, abi: reads, functionName: "currentRoot" }),
    ...Array.from({ length: size }, (_, index) =>
      sepoliaClient.readContract({ address: poolAddress, abi: reads, functionName: "roots", args: [BigInt(index)] }),
    ),
  ]);
  return roots.state !== 0n && known.includes(roots.state) && keystore === roots.keystore;
}

function prepared(note: PendingNote, ready: Ready): Prepared {
  return {
    async estimate(amount, recipient) {
      return BigInt((await quoteFor(amount, recipient)).feeAmount);
    },
    async price(amount, recipient): Promise<Price> {
      const quote = await quoteFor(amount, recipient);
      const params = { processor: SEPOLIA_RELAYER.processorAddress, data: quote.feeCommitment.data };
      return {
        fee: BigInt(quote.feeAmount),
        total: BigInt(quote.amountSent),
        prove: () => withTimeout(ready.prove({ total: BigInt(quote.amountSent), params }), PROOF_TIMEOUT_MS).catch(asProblem),
        relay: (proven) => relay(quote, proven),
      };
    },
    current: async () => (await latestApprovedRoot()) === ready.roots.approved && (await knownToPool(ready)),
  };

  async function quoteFor(amount: bigint, recipient: Address): Promise<WithdrawalRelayerQuote> {
    const { client, refusal } = watched();
    const quote = await relayerThrough(client)
      .getWithdrawalQuote(SEPOLIA_RELAYER, {
        asset: note.tokenId,
        commit: true,
        recipient,
        extraGas: false,
        amount: amount.toString(),
        inputs: 1,
        outputs: 1,
      })
      .catch((error: unknown) => {
        throw refusal() ?? error;
      });
    checkQuote(quote, amount, recipient);
    return quote;
  }
}

/** The proof signs whatever the relayer wrote into its price, so every part of it is checked first. */
export function checkQuote(quote: WithdrawalRelayerQuote, amount: bigint, recipient: Address) {
  const { feeCommitment } = quote;
  const fee = BigInt(quote.feeAmount);
  assertFeeCommitmentLive(feeCommitment.expiration);
  assertDecodedPayoutRoutingMatchesQuote(new EvmPayoutRoutingCodec().decode(feeCommitment.data), recipient, fee, {
    requested: false,
  });
  if (fee < 0n || BigInt(quote.amountSent) !== amount + fee || !isAddressEqual(feeCommitment.asset, NATIVE)) {
    throw new Error("The relayer's price is not for this withdrawal");
  }
}

async function relay({ feeCommitment }: WithdrawalRelayerQuote, { proof, noteData }: Proven): Promise<void> {
  const { client, refusal, posted } = watched();
  try {
    if (tunnel.state.phase !== "open") throw new NotSent();
    // The answer holds the transaction's hash. It is not used: asking the RPC about it would name it.
    await relayerThrough(client).relayWithdrawal(SEPOLIA_RELAYER, {
      signedFeeCommitment: feeCommitment,
      proof,
      noteData,
      inputNullifierNumber: 1,
      outputCommitmentNumber: 1,
    });
  } catch (error) {
    if (!posted()) throw new NotSent("The price ran out first", { cause: error });
    throw refusal() ?? error;
  }
}

const relayerThrough = (httpClient: IHTTPClient) =>
  new RelayerInteractor({ relayers: [SEPOLIA_RELAYER], httpClient, addressSchema: AddressSchema });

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
);

export function spendsInLogs(logs: readonly Log[]): Spend[] {
  return logs.flatMap((log) => {
    if (log.eventName !== "Transacted") return [];
    const { outputCommitments, nullifierHashes, withdrawnValue } = log.args;
    // One transaction can carry several withdrawals; only a lone payment is surely this one's.
    const payments = logs.flatMap((other) =>
      other.eventName === "Relayed" && other.transactionHash === log.transactionHash ? [other.args] : [],
    );
    const [payment] = payments;
    const paid =
      payments.length === 1 && payment && payment._recipientAmount + payment._fee === withdrawnValue
        ? { to: payment._recipient, received: toHex(payment._recipientAmount), fee: toHex(payment._fee) }
        : undefined;
    const withdrawn = {
      hash: log.transactionHash,
      block: toHex(log.blockNumber),
      total: toHex(withdrawnValue),
      ...(paid && { paid }),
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
