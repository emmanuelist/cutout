import {
  AddressSchema,
  CryptoService,
  EvmContextHashService,
  EvmPayoutRoutingCodec,
  Groth16Prover,
  HttpASPDataProvider,
  MerkleService,
  NoteComputationService,
  PoolSessionBuilder,
  PoseidonHashService,
  ProofService,
  RelayerInteractor,
  ViemRPCInteractor,
  WitnessPreparationService,
  type NoteEvent,
} from "../../src/sdk";
import { createPublicClient, http, keccak256, toBytes, toHex } from "viem";
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { ASP_URL, BSC_DEPLOYMENT } from "../../src/bsc";
import { SelfHostedCircuits } from "../../src/circuits";
import { BSC_RPC } from "../../src/chain";
import { requestLog } from "../../src/net/requestLog";
import { routedFetch } from "../../src/net/routedFetch";
import { RoutedHttpClient } from "../../src/net/sdkHttpClient";
import { linkSecrets, openPayments } from "../../src/wallet/linkSecrets";
import { BSC } from "../../src/wallet/networks";
import { linkFor, readLink } from "../../src/wallet/paymentLink";
import { readyTakeBack } from "../../src/wallet/takeBack";
import { readyWithdrawal } from "../../src/wallet/withdraw";
import { CIRCUIT_FILES } from "../../src/circuitFiles";
import { downloadAhead } from "../../src/net/sameOrigin";
import { depositAndKeys } from "../../src/wallet/takeBack.fixture";

// Test page for e2e/sdk.spec.ts: the real SDK, the real BSC addresses (docs/CONTEXT.md) and the
// real deposit circuit, with a key made on the spot. The tunnel is never opened here, so
// the routed fetch must refuse every RPC call. Built separately; never part of the production bundle.
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const RELAYER = {
  name: "0xbow relayer",
  url: "https://relayer-v2-prod-149184580131.us-east1.run.app",
  chainId: bsc.id,
  chainType: "evm",
  status: "active",
  address: "0x9e2f1B234953F46c6091636290E9035618EA3C07",
  processorAddress: "0x01a8Fa4dbb60187aD8d3c3d08E7Fb8C14198A461",
} as const;

async function createSession() {
  const started = performance.now();
  const account = privateKeyToAccount(generatePrivateKey());
  const signature = await account.signMessage({ message: "cutout browser test" });
  const keys = new CryptoService().deriveKeysFromSignature({
    signature,
    signerAddress: account.address,
    revocableKeyIndex: "0x0",
    addressHash: keccak256(toBytes(account.address)),
  });
  const httpClient = new RoutedHttpClient();
  const publicClient = createPublicClient({
    chain: bsc,
    transport: http(BSC_RPC, { fetchFn: routedFetch, retryCount: 0 }),
  });
  const session = await PoolSessionBuilder.fromConfig({
    chainId: bsc.id,
    deployment: BSC_DEPLOYMENT,
    rpcUrl: BSC_RPC,
    ownerAddress: account.address,
    protocolKeys: { ...keys, revocableKeyIndex: "0x0" },
    persistentStorage: { type: "memory" },
  })
    .withRpcInteractor(new ViemRPCInteractor({ publicClient }))
    .withHttpClient(httpClient)
    .withRelayerInteractor(
      new RelayerInteractor({ relayers: [RELAYER], httpClient, addressSchema: AddressSchema }),
    )
    .withAspDataProvider(
      new HttpASPDataProvider({
        aspUrl: ASP_URL,
        chainId: bsc.id,
        entrypointAddress: BSC_DEPLOYMENT.entrypointAddress,
        httpClient,
      }),
    )
    .withCircuitArtifacts(new SelfHostedCircuits())
    .create();
  const exported = await session.exportAccount();
  const outcomes = requestLog.records.map((record) => record.outcome.kind);
  return { notes: exported.notes.length, outcomes, ms: Math.round(performance.now() - started) };
}

async function proveDeposit() {
  const crypto = new CryptoService();
  const hashService = await PoseidonHashService.create();
  const notes = new NoteComputationService({ hashService, cryptoService: crypto });
  const witnesses = new WitnessPreparationService({
    noteComputationService: notes,
    hashService,
    merkleService: new MerkleService({ hashService }),
  });
  const proofs = new ProofService({
    circuitArtifacts: new SelfHostedCircuits(),
    groth16Prover: new Groth16Prover(),
  });
  const owner = privateKeyToAccount(generatePrivateKey()).address;
  const value = toHex(20_000_000_000_000_000n); // 0.02 BNB, the pool's minimum
  const noteAddressHash = notes.computeNoteAddressHash(owner, crypto.generateSecret());
  const depositSecret = crypto.generateSecret();
  const witness = await witnesses.buildDepositWitness({
    noteAddressHash,
    tokenId: NATIVE,
    value,
    context: "0x1",
    depositSecret,
  });
  const label = notes.computeLabel(
    notes.computePrecommitment(noteAddressHash, NATIVE, value),
    depositSecret,
  );
  const commitment = notes.computeFullCommitment({ noteAddressHash, tokenId: NATIVE, value, label });

  await proofs.loadCircuit("deposit");
  const started = performance.now();
  const proof = await proofs.proveDeposit(witness);
  const ms = Math.round(performance.now() - started);
  const tampered = { ...proof, publicSignals: proof.publicSignals.map((s, i) => (i === 0 ? toHex(BigInt(s) + 1n) : s)) };
  return {
    ms,
    verified: await proofs.verifyDeposit(proof),
    tamperedVerified: await proofs.verifyDeposit(tampered),
    commitsToNote: proof.publicSignals.some((s) => BigInt(s) === BigInt(commitment)),
  };
}

/** Taking a deposit back, with the app's own code and the real circuit. */
async function proveTakeBack() {
  const { note, keys, rows } = await depositAndKeys();
  const prove = await readyTakeBack(note, "0x1", keys, {
    saved: () => Promise.resolve(undefined),
    refreshed: () => Promise.resolve(undefined),
    download: () => Promise.resolve(rows),
    isKnownRoot: () => Promise.resolve(true),
  });
  const started = performance.now();
  const { pA, pB, pC, pubSignals } = await prove();
  const ms = Math.round(performance.now() - started);
  // Back from the contract's layout to the one the verifier here reads.
  const proofs = new ProofService({ circuitArtifacts: new SelfHostedCircuits(), groth16Prover: new Groth16Prover() });
  const verify = (signals: readonly bigint[]) =>
    proofs.verifyRagequit({
      proof: {
        pi_a: [...pA, 1n].map((n) => toHex(n)),
        pi_b: [...pB.map(([x, y]) => [toHex(y), toHex(x)]), ["0x1", "0x0"]],
        pi_c: [...pC, 1n].map((n) => toHex(n)),
        protocol: "groth16",
        curve: "bn128",
      },
      publicSignals: signals.map((n) => toHex(n)),
    });
  const owner = BigInt(note.ownerAddress);
  return {
    ms,
    verified: await verify(pubSignals),
    paysOwner: pubSignals.includes(owner) && pubSignals.includes(BigInt(note.value)),
    forThisDeposit: pubSignals.includes(BigInt(note.commitment)),
    verifiedForAnother: await verify(pubSignals.map((n) => (n === owner ? owner + 1n : n))),
  };
}

/** A private withdrawal of 0.0005 plus a fee, with the app's own code and the real circuit. */
async function proveWithdrawal() {
  const { note, keys, history, approved, viewingPublicKey } = await depositAndKeys();
  const readied = performance.now();
  const ready = await readyWithdrawal(note, { ...keys, viewingPublicKey }, history, approved);
  const recipient = privateKeyToAccount(generatePrivateKey()).address;
  const routing = { recipient, feeRecipient: RELAYER.address, feeAmount: 1_000_000_000_000n, nativeGas: 0n };
  const params = { processor: RELAYER.processorAddress, data: new EvmPayoutRoutingCodec().encode(routing) };
  const total = 501_000_000_000_000n;
  // Not timed here: the first proof also waits for 21 MB of files.
  const { proof, noteData, change, nullifier } = await ready.prove({ total, params });
  const readyMs = Math.round(performance.now() - readied);
  const started = performance.now();
  await ready.prove({ total, params });
  const ms = Math.round(performance.now() - started);
  const proofs = new ProofService({ circuitArtifacts: new SelfHostedCircuits(), groth16Prover: new Groth16Prover() });
  const signals = proof.publicSignals.map((signal) => BigInt(signal));
  const swapped = { ...params, data: new EvmPayoutRoutingCodec().encode({ ...routing, recipient: RELAYER.address }) };
  const context = (to: typeof params) => BigInt(new EvmContextHashService().computeTransactContext(to, noteData));
  const forSwapped = proof.publicSignals.map((signal, i) => (i === 7 ? toHex(context(swapped) % FIELD) : signal));
  const secrets = [note.commitment, note.label, note.noteSecret, note.ownerAddress, change.value, change.label];
  return {
    ms,
    readyMs,
    verified: await proofs.verifyTransact(proof, 1, 1),
    paysOut: signals[5] === total,
    boundToRecipient: signals[7] === context(params) % FIELD,
    verifiedForAnother: await proofs.verifyTransact({ ...proof, publicSignals: forSwapped }, 1, 1),
    leftover: BigInt(change.value) === BigInt(note.value) - total && signals[1] === BigInt(change.commitment),
    nullifierIsFirst: signals[0] === BigInt(nullifier),
    namesTheDeposit: secrets.some((secret) => signals.includes(BigInt(secret))),
  };
}

/** Paying another wallet's link, with the app's own code and the real circuit, then opening it as that wallet. */
async function provePayment() {
  const { note, keys, history, approved, viewingPublicKey } = await depositAndKeys();
  const ready = await readyWithdrawal(note, { ...keys, viewingPublicKey }, history, approved);
  const payee = await linkSecrets(mnemonicToAccount("test test test test test test test test test test test junk"), bsc.id);
  const made = payee.at(5);
  // Through the link itself, so that only what it carries can reach the payer.
  const read = readLink(new URL(linkFor({ ...made, network: "bsc", tokenId: NATIVE, amount: 400_000_000_000_000n, expiresAt: Math.floor(Date.now() / 1000) + 600 }, location.origin)).hash);
  if (!read || !("ok" in read)) throw new Error("the link did not come back");
  const fee = 1_000_000_000_000n;
  const params = { processor: RELAYER.address, data: "0x1234" } as const;
  const started = performance.now();
  const { proof, noteData, change, paid } = await ready.prove({ total: fee, params, pays: read.ok });
  const ms = Math.round(performance.now() - started);
  const proofs = new ProofService({ circuitArtifacts: new SelfHostedCircuits(), groth16Prover: new Groth16Prover() });
  const signals = proof.publicSignals.map((signal) => BigInt(signal));
  const events = noteData.map(({ hint, data }): NoteEvent => ({ hint, ephemeralPubKey: `0x${data.slice(2, 66)}`, encryptedPayload: `0x${data.slice(66)}`, blockNumber: "0x1", txHash: "0x1" }));
  const [got] = openPayments(events, payee, [5], BSC);
  const hidden = [read.ok.amount, note.value, change.value, note.label, payee.owner, note.ownerAddress, made.noteSecret, made.noteAddressHash];
  return {
    ms,
    verified: await proofs.verifyTransact(proof, 1, 2),
    onlyTheFeeLeaves: signals.includes(fee),
    changeIsRight: BigInt(change.value) === BigInt(note.value) - fee - read.ok.amount,
    bothNotesProved: signals[1] === BigInt(change.commitment) && signals[2] === BigInt(paid ?? 0),
    payeeCanOpenIt: got?.note.commitment === paid && BigInt(got?.note.value ?? 0) === read.ok.amount,
    amountOrPeopleInPublic: hidden.some((value) => signals.includes(BigInt(value)) || noteData.some(({ hint, data }) => (hint + data).includes(toHex(BigInt(value), { size: 32 }).slice(2)))),
  };
}
const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

export type SdkTest = {
  createSession: typeof createSession;
  proveDeposit: typeof proveDeposit;
  proveTakeBack: typeof proveTakeBack;
  proveWithdrawal: typeof proveWithdrawal;
  provePayment: typeof provePayment;
};
// As the app does on load: a withdrawal proves only with files this download got (D-032).
void downloadAhead(CIRCUIT_FILES);

(globalThis as unknown as { sdkTest: SdkTest }).sdkTest = {
  createSession,
  proveDeposit,
  proveTakeBack,
  proveWithdrawal,
  provePayment,
};
