// A private copy of BNB Chain on this computer (Foundry's anvil), with 0xbow's services played beside it,
// so that the app's own code runs against the real contracts and nothing is spent. The pool's history and
// the approved list are 0xbow's own, with this copy's new events added. Prices come from 0xbow's real
// relayer; what it would then send is sent here instead, by the same calls.
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { createTestClient, encodeAbiParameters, http, keccak256, parseAbi, publicActions, stringToBytes, toHex, walletActions, type Address, type Hex } from "viem";
import { bsc } from "viem/chains";
import { decodeNoteData, PoseidonHashService } from "../src/sdk";
import { rootInSlices } from "../src/wallet/approvals";
import { BSC } from "../src/wallet/networks";

const { deployment, relayer, aspUrl, rpc } = BSC;
const real = globalThis.fetch;

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => {
        resolve(port);
      });
    });
  });
const port = String(await freePort());
const node = `http://127.0.0.1:${port}`;
// A block every second beside the one each transaction gets, so that the clock and the interest keep moving
// while the app works, as they do on the real chain.
const anvil = spawn(
  "anvil",
  ["--fork-url", rpc, "--port", port, "--chain-id", "56", "--hardfork", "prague", "--block-time", "1", "--mixed-mining", "--auto-impersonate", "--no-rate-limit", "--no-storage-caching", "--quiet"],
  { stdio: "ignore" },
);
export const stop = () => anvil.kill();
process.once("exit", stop);

export const chain = createTestClient({ mode: "anvil", chain: bsc, transport: http(node, { timeout: 180_000 }), pollingInterval: 100 })
  .extend(publicActions)
  .extend(walletActions);

const started = async () => {
  for (const until = Date.now() + 60_000; Date.now() < until; ) {
    const block = await chain.getBlockNumber().catch(() => undefined);
    if (block !== undefined) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The copy of BNB Chain did not start within a minute");
};
await Promise.race([
  started(),
  new Promise((_, reject) => {
    anvil.once("error", (cause) => {
      reject(new Error("The rehearsal needs Foundry's anvil: https://getfoundry.sh", { cause }));
    });
  }),
]);

const events = parseAbi([
  "event LeavesInserted(uint256[] _newLeaves, uint256 _root, uint256 _startIndex)",
  "event LeafInserted(uint256 _newLeaf, uint256 _root, uint256 _leafIndex)",
  "event Note(bytes32 indexed hint, bytes data)",
  "event Deposited(uint256 outputCommitment, address indexed asset, uint256 depositedValue, address indexed caller)",
  "event Transacted(uint256[] outputCommitments, uint256[] nullifierHashes, address indexed asset, uint256 withdrawnValue, address indexed caller)",
  "event Ragequit(address indexed ragequitter, address indexed asset, uint256 value, uint256 commitment, uint256 nullifierHash, uint256 label)",
]);
const registry = parseAbi([
  "function ACCESS_ROUTER() view returns (address)",
  "function latestASPRoot() view returns (uint256)",
  "function updateASPRoot(uint256 root, bytes cid)",
]);
const relayAbi = parseAbi([
  "struct TransactProof { uint256[2] pA; uint256[2][2] pB; uint256[2] pC; uint256[][] pubSignals; }",
  "struct TransactParams { address processor; bytes data; }",
  "struct NoteData { bytes32 hint; bytes data; }",
  "function relay(TransactProof proof, TransactParams params, NoteData[] noteData) payable",
  "function registerAndRelay(address account, uint256 authDigest, uint256 nullifyingKeyHash, uint256 deadline, bytes signature, TransactProof proof, TransactParams params, NoteData[] noteData) payable",
  "function withdrawToUnderlying(TransactProof proof, TransactParams params, NoteData[] noteData, uint256 minUnderlyingOut) payable returns (uint256, uint256)",
  "function transact(TransactProof proof, TransactParams params, NoteData[] noteData)",
]);

/** What BNB Chain asks for a unit of gas, about (2026-12-21). */
export const GAS_PRICE = 50_000_000n;
type Send = { from: Address; address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] };
/** This copy signs for any address. Returns the receipt, or throws with the contract's own reason. */
export async function send({ from, ...call }: Send) {
  const request = { account: from, chain: bsc, gasPrice: GAS_PRICE, ...call } as unknown as Parameters<typeof chain.writeContract>[0];
  await chain.simulateContract(request as unknown as Parameters<typeof chain.simulateContract>[0]);
  const receipt = await chain.waitForTransactionReceipt({ hash: await chain.writeContract(request) });
  if (receipt.status !== "success") throw new Error(`${call.functionName} reverted`);
  return receipt;
}

type Row = Record<string, unknown>;
const TABLES = ["deposits", "transacts", "ragequits", "leaves", "keystoreLeaves", "notes"] as const;
type RawHistory = { snapshotBlockNumber: string; generatedAt: string } & Record<(typeof TABLES)[number], Row[]>;

/** May publish the approved list, on this copy only. */
const POSTMAN: Address = "0x00000000000000000000000000000000000ca11e";
let lists: Promise<{ history: RawHistory; approved: bigint[] }> | undefined;
/** 0xbow's own lists, read once, up to the block this copy was made from. The rest is read from the copy. */
const oxbow = () =>
  (lists ??= (async () => {
    const query = `entrypoint=${deployment.entrypointAddress}`;
    const get = async (url: string) => (await real(url)).json() as Promise<unknown>;
    const [history, { leaves }, { forkConfig }] = await Promise.all([
      get(`${aspUrl}/56/public/event-snapshot/payload?${query}`) as Promise<RawHistory>,
      get(`${aspUrl}/association-set/leaves?chainId=56&${query}`) as Promise<{ leaves: string[] }>,
      chain.request<{ Method: "anvil_nodeInfo"; Parameters?: undefined; ReturnType: { forkConfig: { forkBlockNumber: number } } }>({ method: "anvil_nodeInfo" }),
    ]);
    const upTo = Math.min(Number(history.snapshotBlockNumber), forkConfig.forkBlockNumber);
    for (const table of TABLES) history[table] = history[table].filter(({ blockNumber }) => Number(blockNumber) <= upTo);
    history.snapshotBlockNumber = String(upTo);
    // OpenZeppelin's AccessControl keeps a role's holders at keccak(account, keccak(role, 0)).
    const router = await chain.readContract({ address: deployment.aspRegistryAddress, abi: registry, functionName: "ACCESS_ROUTER" });
    const role = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [keccak256(stringToBytes("POSTMAN_ROLE")), 0n]));
    const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [POSTMAN, role]));
    await chain.setStorageAt({ address: router, index: slot, value: toHex(1n, { size: 32 }) });
    await chain.setBalance({ address: POSTMAN, value: 10n ** 18n });
    const approved = leaves.map(BigInt);
    await publish(approved);
    return { history, approved };
  })());

async function publish(labels: readonly bigint[]) {
  const poseidon = await PoseidonHashService.create();
  const root = await rootInSlices(labels, (a, b) => BigInt(poseidon.hash([toHex(a), toHex(b)])));
  if ((await chain.readContract({ address: deployment.aspRegistryAddress, abi: registry, functionName: "latestASPRoot" })) === root) return;
  await send({ from: POSTMAN, address: deployment.aspRegistryAddress, abi: registry, functionName: "updateASPRoot", args: [root, "0x01"] });
}

/** What 0xbow does when it approves a deposit. */
export async function approve(label: bigint) {
  const { approved } = await oxbow();
  approved.push(label);
  await publish(approved);
}

/** The pool's public history in 0xbow's own format, up to this copy's newest block. */
async function history(): Promise<RawHistory> {
  const { history } = await oxbow();
  const fromBlock = BigInt(history.snapshotBlockNumber) + 1n;
  const toBlock = await chain.getBlockNumber({ cacheTime: 0 });
  const all: RawHistory = { ...history, snapshotBlockNumber: String(toBlock), generatedAt: new Date().toISOString() };
  for (const table of TABLES) all[table] = [...history[table]];
  const logs = await chain.getLogs({ address: [deployment.poolAddress, deployment.keystoreAddress], events, strict: true, fromBlock, toBlock });
  const times = new Map<bigint, string>();
  for (const { blockNumber, transactionHash: txHash, logIndex, eventName, args } of logs) {
    if (!times.has(blockNumber)) times.set(blockNumber, new Date(Number((await chain.getBlock({ blockNumber })).timestamp) * 1000).toISOString());
    const at = { txHash, logIndex, blockNumber: String(blockNumber), blockTimestamp: times.get(blockNumber) };
    if (eventName === "LeavesInserted") {
      all.leaves.push(...args._newLeaves.map((leaf, i) => ({ ...at, leaf: String(leaf), leafIndex: String(args._startIndex + BigInt(i)), root: String(args._root), eventType: "inserted" })));
    } else if (eventName === "LeafInserted") {
      all.keystoreLeaves.push({ ...at, leaf: String(args._newLeaf), leafIndex: String(args._leafIndex), root: String(args._root), eventType: "leaf_inserted" });
    } else if (eventName === "Note") {
      all.notes.push({ ...at, hint: args.hint, ...decodeNoteData(args.data) });
    } else if (eventName === "Deposited") {
      all.deposits.push({ ...at, depositAddress: args.caller, outputCommitment: String(args.outputCommitment), depositedValue: String(args.depositedValue), fee: "0", asset: args.asset.toLowerCase() });
    } else if (eventName === "Transacted") {
      all.transacts.push({ ...at, outputCommitments: args.outputCommitments.map(String), nullifierHashes: args.nullifierHashes.map(String), caller: args.caller, withdrawnValue: String(args.withdrawnValue), relayFee: null, encryptedPayload: null, asset: args.asset.toLowerCase() });
    } else {
      all.ragequits.push({ ...at, ragequitter: args.ragequitter, withdrawnValue: String(args.value), commitment: String(args.commitment), nullifierHash: String(args.nullifierHash), label: String(args.label), asset: args.asset.toLowerCase() });
    }
  }
  return all;
}

type RelayBody = {
  proof: { pi_a: string[]; pi_b: string[][]; pi_c: string[]; publicSignals: string[] };
  inputNullifierNumber: number;
  outputCommitmentNumber: number;
  noteData: { hint: Hex; data: Hex }[];
  signedFeeCommitment: { data: Hex };
  processorAddress?: Address;
  minUnderlyingOut?: string;
  registration?: { account: Address; authDigest: Hex; nullifyingKeyHash: Hex; deadline: Hex; signature: Hex };
};
/** Stands in for a vault that pays less than the app was told: the router is asked for this much more. */
export const shortfall = { by: 0n };
/** The gas each relayed transaction took, and what 0xbow's relayer had counted on in its price. */
export const relayed: { gasUsed: bigint; priced: bigint }[] = [];
let priced = 0n;

/** The relayer's own calls (its evm.relay.service.ts and evm.chain.service.ts at c06c4b9). */
async function relay(kind: string | undefined, body: RelayBody): Promise<Response> {
  const { pi_a: a, pi_b: b, pi_c: c, publicSignals } = body.proof;
  const n = (value: string | undefined) => BigInt(value ?? 0);
  const signals = publicSignals.map(BigInt);
  const [inputs, outputs] = [body.inputNullifierNumber, body.outputCommitmentNumber];
  const proof = {
    pA: [n(a[0]), n(a[1])],
    pB: [[n(b[0]?.[1]), n(b[0]?.[0])], [n(b[1]?.[1]), n(b[1]?.[0])]],
    pC: [n(c[0]), n(c[1])],
    pubSignals: [signals.slice(0, inputs), signals.slice(inputs, inputs + outputs), ...signals.slice(inputs + outputs).map((one) => [one])],
  };
  const { registration: r, processorAddress: router, noteData } = body;
  const pays = kind === "transfer";
  const params = { processor: pays ? relayer.address : (router ?? relayer.processorAddress), data: body.signedFeeCommitment.data };
  const call = pays
    ? { address: deployment.poolAddress, functionName: "transact", args: [proof, params, noteData] }
    : r
      ? { address: relayer.processorAddress, functionName: "registerAndRelay", args: [r.account, BigInt(r.authDigest), BigInt(r.nullifyingKeyHash), BigInt(r.deadline), r.signature, proof, params, noteData] }
      : router
        ? { address: router, functionName: "withdrawToUnderlying", args: [proof, params, noteData, n(body.minUnderlyingOut) + shortfall.by] }
        : { address: relayer.processorAddress, functionName: "relay", args: [proof, params, noteData] };
  try {
    const { transactionHash: txHash, gasUsed } = await send({ from: relayer.address, abi: relayAbi, ...call });
    relayed.push({ gasUsed, priced });
    return Response.json({ txHash }, { status: 202 });
  } catch (error) {
    if (shortfall.by === 0n) console.error("The relayer would refuse this:", error);
    return Response.json({ message: String(error) }, { status: 400 });
  }
}

/** Waits for the block a transaction gets, because the app looks at once and then only every four seconds. */
async function mined(said: Response) {
  const [sent] = [await said.json()].flat() as { result?: Hex }[];
  if (sent?.result) await chain.waitForTransactionReceipt({ hash: sent.result });
}

/** Everything the app asked of the chain's server and of 0xbow's approval service, word for word. */
export const asked: string[] = [];

export async function answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === new URL(rpc).origin) {
    const body = init?.body as string;
    asked.push(body);
    const said = await real(node, { method: "POST", headers: { "content-type": "application/json" }, body });
    if (body.includes('"eth_sendRawTransaction"')) await mined(said.clone());
    return said;
  }
  if (url.origin === new URL(relayer.url).origin) {
    const [, , action, , , kind] = url.pathname.split("/");
    if (action === "relay") return relay(kind, JSON.parse(init?.body as string) as RelayBody);
    const quote = await real(url, init);
    priced = BigInt(((await quote.clone().json()) as { txCost?: string }).txCost ?? 0);
    return quote;
  }
  if (url.origin !== new URL(aspUrl).origin) throw new Error(`Nobody answers for ${url.host} here`);
  asked.push(url.href);
  if (url.pathname === "/association-set/leaves") return Response.json({ leaves: (await oxbow()).approved.map(String) });
  // Only what a new block can change is answered here. The rest, such as its public key, is the real service's.
  if (!/\/(event-snapshot\/payload|note-events)$/.test(url.pathname)) return real(url, init);
  const all = await history();
  if (url.pathname.endsWith("/payload")) return Response.json(all);
  const from = Number(url.searchParams.get("since") ?? 0);
  const to = Number(url.searchParams.get("until") ?? Infinity);
  const events_ = all.notes.filter(({ blockNumber }) => Number(blockNumber) >= from && Number(blockNumber) <= to);
  return Response.json({ events: events_, lastSyncedBlock: toHex(BigInt(all.snapshotBlockNumber)), hasMore: false });
}

const circuit = (path: string) => readFile(new URL(`../public${path}`, import.meta.url)).then((bytes) => new Uint8Array(bytes));
/** Stand-ins for the three files of the app that reach outside: the tunnel, the routed fetch and this site's own files. */
export const outside = {
  routedFetch: { DEFAULT_TIMEOUT_MS: 90_000, routedFetch: answer, createRoutedFetch: () => answer },
  tunnel: { tunnel: { state: { phase: "open" }, subscribe: () => () => undefined } },
  sameOrigin: { fetchOwnFile: circuit, ownFile: circuit, heldFile: circuit, downloadAhead: () => Promise.resolve(), NotDownloaded: class extends Error {} },
};
