import { beforeAll, describe, expect, it, vi } from "vitest";
import { depositAndKeys } from "./takeBack.fixture";
import { KeysUnconfirmed, readyTakeBack, type KeyList } from "./takeBack";

let example: Awaited<ReturnType<typeof depositAndKeys>>;
beforeAll(async () => {
  example = await depositAndKeys();
});

function ready(change: Partial<KeyList>) {
  const list = {
    saved: vi.fn<KeyList["saved"]>(change.saved ?? (() => Promise.resolve(undefined))),
    refreshed: vi.fn<KeyList["refreshed"]>(change.refreshed ?? (() => Promise.resolve(undefined))),
    download: vi.fn<KeyList["download"]>(change.download ?? (() => Promise.resolve(example.rows))),
    isKnownRoot: vi.fn<KeyList["isKnownRoot"]>(change.isKnownRoot ?? (() => Promise.resolve(true))),
  };
  return { list, result: readyTakeBack(example.note, "0x1", example.keys, list) };
}

// The proof itself is made and verified in a real browser: e2e/sdk.spec.ts.
describe("the key list behind taking a deposit back", () => {
  it("uses the saved copy when it has our key and the registry knows its root", async () => {
    const { list, result } = ready({ saved: () => Promise.resolve(example.rows) });
    expect(await result).toBeTypeOf("function");
    expect(list.isKnownRoot).toHaveBeenCalledOnce();
    expect(list.download).not.toHaveBeenCalled();
  });

  it("brings the saved copy up to now, where that can be done, before downloading it all", async () => {
    const { list, result } = ready({ saved: () => Promise.resolve(example.rows.slice(0, 2)), refreshed: () => Promise.resolve(example.rows) });
    expect(await result).toBeTypeOf("function");
    expect(list.download).not.toHaveBeenCalled();
    const broken = ready({ refreshed: () => Promise.reject(new Error("no answer")) });
    expect(await broken.result).toBeTypeOf("function");
    expect(broken.list.download).toHaveBeenCalledOnce();
  });

  it("downloads it when the saved copy is missing, unreadable, older than our key or no longer known", async () => {
    let asked = 0;
    for (const change of [
      {},
      { saved: () => Promise.reject(new Error("disk")) },
      { saved: () => Promise.resolve(example.rows.slice(0, 2)) },
      { saved: () => Promise.resolve(example.rows), isKnownRoot: () => Promise.resolve(++asked > 1) },
    ] satisfies Partial<KeyList>[]) {
      const { list, result } = ready(change);
      expect(await result).toBeTypeOf("function");
      expect(list.download).toHaveBeenCalledOnce();
    }
  });

  it("stops when the registry does not know the root, or a key is missing", async () => {
    await expect(ready({ isKnownRoot: () => Promise.resolve(false) }).result).rejects.toBeInstanceOf(KeysUnconfirmed);
    const gap = { download: () => Promise.resolve(example.rows.filter((_, i) => i !== 1)) };
    await expect(ready(gap).result).rejects.toBeInstanceOf(KeysUnconfirmed);
  });

  it("passes on a lost connection as it is", async () => {
    await expect(ready({ download: () => Promise.reject(new Error("no answer")) }).result).rejects.toThrow("no answer");
    await expect(ready({ isKnownRoot: () => Promise.reject(new Error("no answer")) }).result).rejects.toThrow("no answer");
  });
});
