import { describe, expect, it, vi } from "vitest";
import { RoutedHttpClient } from "./sdkHttpClient";
import { RequestLog } from "./requestLog";
import { createRoutedFetch } from "./routedFetch";
import { PROBE_MS, QUIET_MS, RequestInterrupted, Tunnel, TunnelNotOpen } from "./tunnel";
import type { FromWorker, ToWorker } from "./tunnelMessages";

const GATEWAYS = [
  { host: "one.example", identity: "one" },
  { host: "two.example", identity: "two" },
];

/** Stands in for the browser worker, so each failure can be triggered on purpose. */
class ScriptedWorker {
  readonly sent: ToWorker[] = [];
  terminated = false;
  loads = true;
  readonly #listeners = new Map<string, ((event: Event) => void)[]>();
  readonly #onSend: (message: ToWorker, worker: ScriptedWorker) => void;

  constructor(onSend: (message: ToWorker, worker: ScriptedWorker) => void) {
    this.#onSend = onSend;
  }
  postMessage = (message: ToWorker) => {
    this.sent.push(message);
    this.#onSend(message, this);
  };
  terminate = () => {
    this.terminated = true;
  };
  addEventListener = (type: string, listener: unknown) => {
    this.#listeners.set(type, [
      ...(this.#listeners.get(type) ?? []),
      listener as (event: Event) => void,
    ]);
    if (type === "message" && this.loads) {
      queueMicrotask(() => {
        this.emit({ type: "loaded" });
      });
    }
  };
  emit(message: FromWorker) {
    for (const listener of this.#listeners.get("message") ?? []) {
      listener(new MessageEvent("message", { data: message }));
    }
  }
}

function setup(onSend: (message: ToWorker, worker: ScriptedWorker) => void) {
  const workers: ScriptedWorker[] = [];
  const tunnel = new Tunnel(() => {
    const worker = new ScriptedWorker(onSend);
    workers.push(worker);
    return worker;
  }, GATEWAYS);
  const log = new RequestLog();
  return { tunnel, workers, log, routed: createRoutedFetch(tunnel, log) };
}

const opens = (message: ToWorker, worker: ScriptedWorker) => {
  if (message.type === "open") worker.emit({ type: "open" });
};
const requests = (worker: ScriptedWorker | undefined) =>
  worker?.sent.filter((message) => message.type === "fetch") ?? [];

const URL_WITH_SECRET = "https://relayer.example/v1/relay?recipient=0xabc";

describe("fail closed", () => {
  it("sends nothing before the tunnel is open, and says so", async () => {
    const direct = vi.spyOn(globalThis, "fetch");
    const { workers, routed, log } = setup(opens);
    await expect(routed(URL_WITH_SECRET)).rejects.toBeInstanceOf(TunnelNotOpen);
    expect(workers).toHaveLength(0);
    expect(direct).not.toHaveBeenCalled();
    expect(log.records.map((r) => r.outcome.kind)).toEqual(["not-sent"]);
    direct.mockRestore();
  });

  it("sends nothing after the tunnel drops, and kills the client", async () => {
    const direct = vi.spyOn(globalThis, "fetch");
    const { tunnel, workers, routed } = setup(opens);
    await tunnel.open();
    const inFlight = routed(URL_WITH_SECRET);
    await vi.waitFor(() => {
      expect(requests(workers[0])).toHaveLength(1);
    });
    workers[0]?.emit({ type: "down", reason: "exit_silent" });
    await expect(inFlight).rejects.toBeInstanceOf(RequestInterrupted);
    expect(tunnel.state).toEqual({ phase: "down", reason: "exit_silent" });
    expect(workers[0]?.terminated).toBe(true);
    await expect(routed(URL_WITH_SECRET)).rejects.toBeInstanceOf(TunnelNotOpen);
    expect(requests(workers[0])).toHaveLength(1);
    expect(direct).not.toHaveBeenCalled();
    direct.mockRestore();
  });

  it("sends nothing after the user closes it", async () => {
    const { tunnel, workers, routed } = setup(opens);
    await tunnel.open();
    tunnel.close();
    expect(workers[0]?.terminated).toBe(true);
    await expect(routed(URL_WITH_SECRET)).rejects.toBeInstanceOf(TunnelNotOpen);
  });

  it("refuses an unencrypted address", async () => {
    const { tunnel, routed, workers } = setup(opens);
    await tunnel.open();
    await expect(routed("http://relayer.example/")).rejects.toThrow("not encrypted");
    expect(requests(workers[0])).toHaveLength(0);
  });
});

describe("opening", () => {
  it("tries the next gateway when one fails, with a new identity each time", async () => {
    let first = true;
    const { tunnel, workers } = setup((message, worker) => {
      if (message.type !== "open") return;
      if (first) worker.emit({ type: "down", reason: "refused" });
      else worker.emit({ type: "open" });
      first = false;
    });
    await tunnel.open();
    expect(tunnel.state.phase).toBe("open");
    expect(workers).toHaveLength(2);
    expect(workers[0]?.terminated).toBe(true);
    const [a, b] = workers.map((worker) => worker.sent[0]);
    if (a?.type !== "open" || b?.type !== "open") throw new Error("expected open messages");
    expect(new Set([a.gateway, b.gateway])).toEqual(new Set(["one", "two"]));
    expect(a.clientId).not.toBe(b.clientId);
    // Both gateways could see the IP, so both stay on record, even after closing.
    tunnel.close();
    expect(new Set(tunnel.attempts.map(({ host }) => host))).toEqual(new Set(["one.example", "two.example"]));
  });

  it("reports down when every gateway fails, and can be opened again", async () => {
    let working = false;
    const { tunnel } = setup((message, worker) => {
      if (message.type === "open") worker.emit(working ? { type: "open" } : { type: "down", reason: "refused" });
    });
    await tunnel.open();
    expect(tunnel.state).toEqual({ phase: "down", reason: "refused" });
    working = true;
    await tunnel.open();
    expect(tunnel.state.phase).toBe("open");
  });

  it("gives up on gateways that never answer", async () => {
    vi.useFakeTimers();
    const { tunnel, workers } = setup(() => undefined);
    const opening = tunnel.open();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(tunnel.state).toMatchObject({ phase: "opening", step: "connecting" });
    await vi.advanceTimersByTimeAsync(130_000);
    await opening;
    expect(tunnel.state.phase).toBe("down");
    expect(workers.every((worker) => worker.terminated)).toBe(true);
    vi.useRealTimers();
  });

  it("allows a slow download of the client, then still connects", async () => {
    vi.useFakeTimers();
    const worker = new ScriptedWorker(opens);
    worker.loads = false;
    const tunnel = new Tunnel(() => worker, GATEWAYS);
    const opening = tunnel.open();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(tunnel.state).toMatchObject({ phase: "opening", step: "loading" });
    expect(worker.sent).toEqual([]);
    worker.emit({ type: "loaded" });
    await opening;
    expect(tunnel.state.phase).toBe("open");
    vi.useRealTimers();
  });

  it("stays closed when cancelled while opening", async () => {
    const { tunnel, workers } = setup(() => undefined);
    const opening = tunnel.open();
    await vi.waitFor(() => {
      expect(workers).toHaveLength(1);
    });
    tunnel.close();
    workers[0]?.emit({ type: "open" });
    await opening;
    expect(tunnel.state).toEqual({ phase: "closed" });
    expect(workers).toHaveLength(1);
  });

  it("uses lighter cover only when asked", async () => {
    const { tunnel, workers } = setup(opens);
    await tunnel.open();
    tunnel.close();
    await tunnel.open("light");
    expect(workers.map((w) => (w.sent[0]?.type === "open" ? w.sent[0].cover : ""))).toEqual(["full", "light"]);
  });
});

describe("requests", () => {
  const answering = (status: number, body: string) => (message: ToWorker, worker: ScriptedWorker) => {
    opens(message, worker);
    if (message.type !== "fetch") return;
    const bytes = new Uint8Array(new TextEncoder().encode(body)).buffer;
    worker.emit({ type: "response", id: message.id, status, statusText: "", headers: [], body: bytes });
  };

  it("returns the answer and records host, method, status and time, but no path", async () => {
    const { tunnel, routed, log } = setup(answering(200, '{"ok":true}'));
    await tunnel.open();
    const response = await routed(URL_WITH_SECRET, { method: "POST", body: "{}" });
    expect(await response.json()).toEqual({ ok: true });
    const [record] = log.records;
    expect(record).toMatchObject({
      host: "relayer.example",
      method: "POST",
      route: "nym",
      outcome: { kind: "answered", status: 200 },
    });
    expect(record?.ms).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(log.records)).not.toContain("recipient");
  });

  it("repeats once when a stale connection refuses at once, and only then", async () => {
    const stale = (message: ToWorker, worker: ScriptedWorker) => {
      opens(message, worker);
      if (message.type === "fetch") {
        worker.emit({ type: "error", id: message.id, message: "hyper error: operation was canceled" });
      }
    };
    const { tunnel, workers, routed } = setup(stale);
    await tunnel.open();
    await expect(routed(URL_WITH_SECRET, { method: "POST" })).rejects.toThrow("canceled");
    expect(requests(workers[0])).toHaveLength(2);
  });

  it("never repeats a relay request that failed or timed out", async () => {
    const { tunnel, workers, routed, log } = setup((message, worker) => {
      opens(message, worker);
      if (message.type === "fetch") {
        worker.emit({ type: "error", id: message.id, message: "operation timed out" });
      }
    });
    await tunnel.open();
    const client = new RoutedHttpClient(routed);
    await expect(client.post(URL_WITH_SECRET, {})).rejects.toThrow("timed out");
    expect(requests(workers[0])).toHaveLength(1);
    expect(log.records[0]?.outcome).toMatchObject({ kind: "failed", message: expect.stringMatching(/^No answer in time/) as string });
  });

  it("keeps the address out of the log when the client's error contains it", async () => {
    const { tunnel, routed, log } = setup((message, worker) => {
      opens(message, worker);
      if (message.type === "fetch") {
        worker.emit({ type: "error", id: message.id, message: `error sending request for ${URL_WITH_SECRET}` });
      }
    });
    await tunnel.open();
    await expect(routed(URL_WITH_SECRET)).rejects.toThrow();
    expect(log.records[0]?.outcome.kind).toBe("failed");
    expect(JSON.stringify(log.records)).not.toContain("recipient");
  });

  it("says a request that timed out may have gone through", async () => {
    const { tunnel, routed } = setup(opens);
    await tunnel.open();
    const client = new RoutedHttpClient(routed);
    await expect(client.post(URL_WITH_SECRET, {}, { timeout: 20 })).rejects.toThrow(
      "may still have gone through",
    );
  });

  it("passes the relayer's reason on when it rejects", async () => {
    const { tunnel, routed } = setup(answering(400, "FeeCommitmentExpired"));
    await tunnel.open();
    await expect(new RoutedHttpClient(routed).post(URL_WITH_SECRET, {})).rejects.toMatchObject({
      status: 400,
      body: "FeeCommitmentExpired",
    });
  });
});

describe("a tunnel that goes silent", () => {
  const request = { url: "https://asp.example/history", method: "GET", headers: {}, body: undefined };
  const opened = async () => {
    vi.useFakeTimers();
    const { tunnel, workers } = setup(opens);
    await tunnel.open("light");
    const probe = vi.fn<() => Promise<void>>();
    tunnel.watchWith(probe);
    return { tunnel, workers, probe };
  };

  it("is tested once nothing has come back for a while, and closed when the test gets no answer", async () => {
    const { tunnel, workers, probe } = await opened();
    probe.mockReturnValue(new Promise(() => undefined));
    const waiting = tunnel.send(request, new AbortController().signal);
    const failed = expect(waiting).rejects.toBeInstanceOf(RequestInterrupted);
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10_000);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(tunnel.state.phase).toBe("open");
    await vi.advanceTimersByTimeAsync(PROBE_MS);
    expect(tunnel.state).toEqual({ phase: "down", reason: "exit_silent" });
    expect(workers[0]?.terminated).toBe(true);
    await failed;
    vi.useRealTimers();
  });

  it("stays open while a slow download is still arriving and the test answers", async () => {
    const { tunnel, probe } = await opened();
    probe.mockResolvedValue(undefined);
    void tunnel.send(request, new AbortController().signal).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10_000);
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(PROBE_MS * 2);
    expect(tunnel.state.phase).toBe("open");
    // An answer resets the quiet time: one small read per quiet minute, at 60, 120, 180 and 240 s.
    expect(probe).toHaveBeenCalledTimes(4);
    tunnel.close();
    vi.useRealTimers();
  });

  it("is never tested while nothing is waiting", async () => {
    const { tunnel, probe } = await opened();
    await vi.advanceTimersByTimeAsync(QUIET_MS * 5);
    expect(probe).not.toHaveBeenCalled();
    expect(tunnel.state.phase).toBe("open");
    tunnel.close();
    vi.useRealTimers();
  });
});
