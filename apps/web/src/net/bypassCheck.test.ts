import { describe, expect, it } from "vitest";
import { tryDirect } from "./bypassCheck";
import { BSC_RPC } from "./probe";

const violation = (blockedURI: string) =>
  Object.assign(new Event("securitypolicyviolation"), { blockedURI, effectiveDirective: "connect-src" });

describe("tryDirect", () => {
  it("reports a refusal only when the browser reports one for that host", async () => {
    const events = new EventTarget();
    const result = await tryDirect(BSC_RPC, {
      events: events as unknown as Document,
      send: () => {
        queueMicrotask(() => events.dispatchEvent(violation(`${BSC_RPC}/`)));
        return Promise.reject(new TypeError("Failed to fetch"));
      },
    });
    expect(result).toEqual({ kind: "refused", directive: "connect-src" });
  });

  it("calls an answer a bypass", async () => {
    const result = await tryDirect(BSC_RPC, {
      events: new EventTarget() as unknown as Document,
      send: () => Promise.resolve(new Response("{}", { status: 200 })),
    });
    expect(result).toEqual({ kind: "sent", status: 200 });
  });

  it("never calls a failure safe without the browser's report, nor one about another host", async () => {
    const events = new EventTarget();
    const result = await tryDirect(BSC_RPC, {
      events: events as unknown as Document,
      send: () => {
        events.dispatchEvent(violation("https://elsewhere.example/"));
        return Promise.reject(new TypeError("Failed to fetch"));
      },
    });
    expect(result).toEqual({ kind: "unclear" });
  });
});
