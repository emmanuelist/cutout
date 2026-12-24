import { describe, expect, it, vi } from "vitest";
import { LatestBlock } from "./probe";
import { RequestLog } from "./requestLog";
import type { TunnelRequest, TunnelResponse } from "./tunnel";

const answers = (status: number, body: string) =>
  vi.fn<(request: TunnelRequest, signal: AbortSignal) => Promise<TunnelResponse>>(() =>
    Promise.resolve({ status, statusText: "", headers: [], body: new Uint8Array(new TextEncoder().encode(body)).buffer }),
  );

describe("the tunnel's own small read", () => {
  it("asks for the latest block through the sender it is given, and keeps it with when it was read", async () => {
    const latest = new LatestBlock(new RequestLog());
    const changed = vi.fn();
    latest.subscribe(changed);
    const send = answers(200, '{"jsonrpc":"2.0","id":1,"result":"0x10"}');
    const before = Date.now();
    await latest.ask({ send }, "opening");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({ url: "https://bsc-rpc.publicnode.com/", method: "POST" });
    expect(latest.read?.block).toBe(16n);
    expect(latest.read?.at).toBeGreaterThanOrEqual(before);
    expect(latest.read?.ms).toBeGreaterThanOrEqual(0);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("takes any answer as a sign of life, because a busy or broken server is not a dead tunnel", async () => {
    for (const [status, body] of [
      [429, "Too Many Requests"],
      [503, "<html>"],
      [200, '{"error":{"code":-32000}}'],
    ] as const) {
      const latest = new LatestBlock(new RequestLog());
      await expect(latest.ask({ send: answers(status, body) }, "keep-alive")).resolves.toBeUndefined();
      expect(latest.read).toBeUndefined();
    }
  });

  it("fails when nothing comes back", async () => {
    const send = () => Promise.reject(new Error("operation timed out"));
    await expect(new LatestBlock(new RequestLog()).ask({ send }, "keep-alive")).rejects.toThrow("timed out");
  });

  it("is marked in the request log when it only keeps the tunnel open", async () => {
    const log = new RequestLog();
    const latest = new LatestBlock(log);
    await latest.ask({ send: answers(200, '{"result":"0x1"}') }, "opening");
    await latest.ask({ send: answers(200, '{"result":"0x2"}') }, "keep-alive");
    expect(log.records.map(({ keepAlive }) => keepAlive)).toEqual([false, true]);
  });
});
