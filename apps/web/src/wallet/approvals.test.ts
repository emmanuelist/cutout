import { toHex } from "viem";
import { describe, expect, it, vi } from "vitest";
import { MerkleService, PoseidonHashService, type PendingNote } from "../sdk";
import { Approvals, rootInSlices, type ApprovalSources } from "./approvals";

const note = (label: string) => ({ label }) as unknown as PendingNote;
const OURS = { hash: "0xaa", note: note("7") } as const;

function setup(change: Pick<Partial<ApprovalSources>, "download"> = {}) {
  const sources = {
    chainRoot: vi.fn<ApprovalSources["chainRoot"]>(() => Promise.resolve(3n)),
    download: vi.fn<ApprovalSources["download"]>(change.download ?? (() => Promise.resolve([1n, 2n]))),
    computeRoot: (labels: bigint[]) => Promise.resolve(labels.reduce((sum, label) => sum + label, 0n)),
    labelOf: ({ label }: PendingNote) => Promise.resolve(BigInt(label)),
  };
  return { sources, approvals: new Approvals(sources) };
}

describe("Approvals", () => {
  it("says a deposit is not approved yet only after a complete list the chain confirms", async () => {
    const { approvals } = setup();
    expect(approvals.state.answers.get("0xaa")).toBeUndefined();
    await approvals.check([OURS]);
    expect(approvals.state.answers.get("0xaa")?.approved).toBe(false);
  });

  it("downloads the list again only when the chain's root moves, then finds the approval", async () => {
    const { approvals, sources } = setup();
    await approvals.check([OURS]);
    await approvals.check([OURS]);
    expect(sources.download).toHaveBeenCalledTimes(1);
    sources.chainRoot.mockResolvedValue(10n);
    sources.download.mockResolvedValue([1n, 2n, 7n]);
    await approvals.check([OURS]);
    expect(sources.download).toHaveBeenCalledTimes(2);
    expect(approvals.state.answers.get("0xaa")?.approved).toBe(true);
  });

  it("gives no answer from a list the chain does not know", async () => {
    const { approvals } = setup({ download: () => Promise.resolve([7n]) });
    await approvals.check([OURS]);
    expect(approvals.state).toMatchObject({ failure: "refused", checking: undefined });
    expect(approvals.state.answers.size).toBe(0);
  });

  it("gives no answer when the download or the chain fails, and can try again", async () => {
    for (const broken of ["download", "chainRoot"] as const) {
      const { approvals, sources } = setup();
      sources[broken].mockRejectedValueOnce(new Error("timed out"));
      await approvals.check([OURS]);
      expect(approvals.state.failure).toBe("unreachable");
      expect(approvals.state.answers.size).toBe(0);
      await approvals.check([OURS]);
      expect(approvals.state.failure).toBeUndefined();
      expect(approvals.state.answers.get("0xaa")?.approved).toBe(false);
    }
  });

  // The list takes minutes on a slow line, and money can be found or paid in meanwhile.
  it("also answers for money that turned up while the list was on its way", async () => {
    let arrive: (labels: bigint[]) => void = () => undefined;
    const { approvals, sources } = setup({ download: () => new Promise((resolve) => (arrive = resolve)) });
    const first = approvals.check([OURS]);
    await vi.waitFor(() => {
      expect(sources.download).toHaveBeenCalledTimes(1);
    });
    await approvals.check([OURS, { hash: "0xbb", note: note("2") }]);
    arrive([1n, 2n]);
    await first;
    expect(sources.download).toHaveBeenCalledTimes(1);
    expect([...approvals.state.answers].map(([hash, { approved }]) => [hash, approved])).toEqual([["0xaa", false], ["0xbb", true]]);
  });

  it("never passes a deposit to the service", async () => {
    const { approvals, sources } = setup();
    await approvals.check([OURS]);
    expect(sources.download).toHaveBeenCalledWith();
  });
});

describe("the list's root", () => {
  it("matches the SDK's own, for even, odd and single lists", async () => {
    const hashService = await PoseidonHashService.create();
    const sdk = new MerkleService({ hashService });
    for (const size of [1, 2, 3, 7, 100]) {
      const leaves = Array.from({ length: size }, (_, i) => BigInt(i + 1) ** 20n);
      const root = await rootInSlices(leaves, (l, r) => BigInt(hashService.hash([toHex(l), toHex(r)])));
      expect(root).toBe(BigInt(await sdk.computeRoot(leaves.map((leaf) => toHex(leaf, { size: 32 })))));
    }
  });
});
