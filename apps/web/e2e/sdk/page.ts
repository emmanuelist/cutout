import {
  AddressSchema,
  CryptoService,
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
} from "../../src/sdk";
import { createPublicClient, http, keccak256, toBytes, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { SelfHostedCircuits } from "../../src/circuits";
import { requestLog } from "../../src/net/requestLog";
import { routedFetch } from "../../src/net/routedFetch";
import { RoutedHttpClient } from "../../src/net/sdkHttpClient";

// Test page for e2e/sdk.spec.ts: the real SDK, the real BSC addresses (docs/CONTEXT.md) and the
// real deposit circuit, with a key made on the spot. The tunnel is never opened here, so
// the routed fetch must refuse every RPC call. Built separately; never part of the production bundle.
const BSC = {
  entrypointAddress: "0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3",
  poolAddress: "0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed",
  keystoreAddress: "0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71", // public contract address gitleaks:allow
  aspRegistryAddress: "0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0",
  relaySwapsAddress: "0x0000000000000000000000000000000000000000",
} as const;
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
const RPC = "https://bsc-rpc.publicnode.com";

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
    transport: http(RPC, { fetchFn: routedFetch, retryCount: 0 }),
  });
  const session = await PoolSessionBuilder.fromConfig({
    chainId: bsc.id,
    deployment: BSC,
    rpcUrl: RPC,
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
        aspUrl: "https://api-v2.0xbow.io",
        chainId: bsc.id,
        entrypointAddress: BSC.entrypointAddress,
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

export type SdkTest = { createSession: typeof createSession; proveDeposit: typeof proveDeposit };
(globalThis as unknown as { sdkTest: SdkTest }).sdkTest = { createSession, proveDeposit };
