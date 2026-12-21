import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
});

// Each test gets fresh module state: what was downloaded, and the page-load download.
let mod: typeof import("./sameOrigin");
beforeEach(async () => {
  vi.resetModules();
  mod = await import("./sameOrigin");
});

const WASM = "/circuits/transact_1x1/transact_1x1.wasm";
const ZKEY = "/circuits/transact_1x1/groth16_pkey.zkey";

describe("files needed at withdrawal time", () => {
  it("are never fetched then when the page did not download them", async () => {
    const fetches: string[] = [];
    vi.stubGlobal("fetch", (url: URL) => {
      fetches.push(url.pathname);
      return Promise.resolve(new Response(new Uint8Array([1])));
    });
    await expect(mod.heldFile(WASM)).rejects.toBeInstanceOf(mod.NotDownloaded);
    expect(fetches).toEqual([]);
  });

  it("wait for the page-load download when it has not reached them yet", async () => {
    const fetches: string[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      fetches.push(url.pathname);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Response(new Uint8Array([7]));
    });
    void mod.downloadAhead(["/circuits/deposit/deposit.wasm", WASM]);
    expect(await mod.heldFile(WASM)).toEqual(new Uint8Array([7]));
    expect(fetches).toEqual(["/circuits/deposit/deposit.wasm", WASM]);
  });

  it("are not tried again when the page-load download failed", async () => {
    const fetches: string[] = [];
    vi.stubGlobal("fetch", (url: URL) => {
      fetches.push(url.pathname);
      return Promise.reject(new Error("TLS failure"));
    });
    await mod.downloadAhead([ZKEY]);
    await expect(mod.heldFile(ZKEY)).rejects.toBeInstanceOf(mod.NotDownloaded);
    expect(fetches).toEqual([ZKEY]);
  });
});
