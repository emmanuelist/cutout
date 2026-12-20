import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TunnelState } from "./net/tunnel";
import { Pool, type PoolSources } from "./pool/poolState";
import { PoolPanel } from "./PoolPanel";

afterEach(cleanup);

const OPEN: TunnelState = {
  phase: "open",
  gateway: { host: "one.example", identity: "one" },
  cover: "full",
  openedInMs: 1,
};
const via = (state: TunnelState) => ({ state, subscribe: () => () => undefined });

describe("PoolPanel", () => {
  it("reads nothing and shows nothing while the tunnel is closed", () => {
    const sources = vi.fn(() => Promise.reject(new Error("not needed")));
    const { container } = render(<PoolPanel pool={new Pool(sources)} via={via({ phase: "closed" })} />);
    expect(container.textContent).toBe("");
    expect(sources).not.toHaveBeenCalled();
  });

  it("shows no pool figures when the contracts refuse the history, and can try again", async () => {
    const download = vi.fn(() => Promise.resolve({ snapshotBlockNumber: "0x64" }));
    const sources = {
      key: "bsc",
      download,
      build: () => Promise.resolve({}),
      check: () => Promise.resolve({ stateKnown: false, keystoreKnown: true, block: 100n }),
      cache: { read: () => Promise.resolve(undefined), write: () => Promise.resolve() },
    } as unknown as PoolSources;
    render(<PoolPanel pool={new Pool(() => Promise.resolve(sources))} via={via(OPEN)} />);
    expect(await screen.findByRole("heading", { name: "Pool data refused." })).toBeTruthy();
    expect(screen.queryByText(/Entries in/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Read it again" }));
      await Promise.resolve();
    });
    expect(download).toHaveBeenCalledTimes(2);
  });
});
