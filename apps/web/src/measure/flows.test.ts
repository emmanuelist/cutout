import { describe, expect, it } from "vitest";
import { BSC } from "../wallet/networks";
import { ECHO_URL, FLOWS, ROUNDS, median, seenIp, time } from "./flows";

const answer = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("median", () => {
  it("takes the middle of an odd count and the mean of the two middles of an even one", () => {
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 30, 20])).toBe(25);
  });
});

describe("the measured flows", () => {
  it("are three requests the wallet really makes on BNB Chain", () => {
    expect(FLOWS.map((flow) => flow.key)).toEqual(["block", "approval", "relayer"]);
    expect(FLOWS[0]?.url).toBe(BSC.rpc);
    expect(FLOWS[1]?.url).toContain(`chainId=${String(BSC.id)}`);
    expect(FLOWS[1]?.url).toContain(BSC.deployment.entrypointAddress);
    expect(FLOWS[2]?.url).toBe(`${BSC.relayer.url}/v1/details`);
  });

  it("accept only the real answer, not an error body", () => {
    const [block, approval] = FLOWS;
    expect(block?.ok({ result: "0x10" })).toBe(true);
    expect(block?.ok({ error: { code: -32000 } })).toBe(false);
    expect(approval?.ok({ root: "123" })).toBe(true);
    expect(approval?.ok({ message: "not found" })).toBe(false);
  });
});

describe("time", () => {
  const block = FLOWS[0];
  if (!block) throw new Error("no block flow");

  it("sends each flow ROUNDS times, one after another, and never caches", async () => {
    const seen: RequestInit[] = [];
    const result = await time(block, (_url, init) => {
      seen.push(init ?? {});
      return answer({ result: "0x1" });
    });
    expect(seen).toHaveLength(ROUNDS);
    expect(seen.every((init) => init.cache === "no-store" && init.method === "POST")).toBe(true);
    expect("ms" in result).toBe(true);
  });

  it("reports a refused answer and stops, without retrying", async () => {
    let calls = 0;
    const result = await time(block, () => {
      calls++;
      return answer({ error: "busy" }, 429);
    });
    expect(result).toEqual({ failed: "answered 429" });
    expect(calls).toBe(1);
  });

  it("reports a request that never got an answer", async () => {
    expect(await time(block, () => Promise.reject(new TypeError("Failed to fetch")))).toEqual({ failed: "no answer" });
  });
});

describe("seenIp", () => {
  it("asks the echo service and returns the address it saw", async () => {
    let asked = "";
    const result = await seenIp((url) => {
      asked = url instanceof Request ? url.url : url.toString();
      return answer({ ip: "192.0.2.1" });
    });
    expect(asked).toBe(ECHO_URL);
    expect(result).toEqual({ ip: "192.0.2.1" });
  });

  it("says so when there is no address or no answer", async () => {
    expect(await seenIp(() => answer({}))).toEqual({ failed: "no address in the answer" });
    expect(await seenIp(() => Promise.reject(new Error("down")))).toEqual({ failed: "no answer" });
  });
});
