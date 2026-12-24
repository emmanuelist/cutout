// Runs the Nym client. It lives in its own worker because the client cannot be reopened once
// closed: ending this worker kills the client and its sockets, and a new worker starts clean.
// It also keeps decoding the 18 MB client off the main thread.
import { getTunnelState, mixFetch, setupMixTunnel } from "@nymproject/mix-fetch";
import type { FromWorker, ToWorker } from "./tunnelMessages";

const STATE_CHECK_MS = 2_000;

const send = (message: FromWorker, transfer: Transferable[] = []) => {
  self.postMessage(message, { transfer });
};
const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function open(request: Extract<ToWorker, { type: "open" }>) {
  try {
    await setupMixTunnel({
      preferredGateway: request.gateway,
      clientId: request.clientId,
      forceTls: true,
      disablePoissonTraffic: request.cover === "light",
      connectTimeoutMs: request.timeoutMs,
    });
    send({ type: "open" });
  } catch (error) {
    send({ type: "down", reason: text(error) });
    return;
  }
  // The tunnel's clock runs here because a browser slows the timers of a hidden page to about one a
  // minute, too slow to keep a Nym exit from forgetting us. It does not slow a worker's.
  const timer = setInterval(() => {
    send({ type: "tick", at: Date.now() });
    void getTunnelState().then((tunnel) => {
      if (tunnel.state === "ready") return;
      clearInterval(timer);
      send({
        type: "down",
        reason: tunnel.state === "failed" ? tunnel.reason.kind : tunnel.state,
      });
    });
  }, STATE_CHECK_MS);
}

async function forward({ id, url, method, headers, body }: Extract<ToWorker, { type: "fetch" }>) {
  try {
    const init: RequestInit = { method, headers };
    if (body !== undefined) init.body = body as BodyInit;
    const response = await mixFetch(url, init);
    const bytes = await response.arrayBuffer();
    send(
      {
        type: "response",
        id,
        status: response.status,
        statusText: response.statusText,
        headers: [...response.headers],
        body: bytes,
      },
      [bytes],
    );
  } catch (error) {
    send({ type: "error", id, message: text(error) });
  }
}

// Imports have run, so the client is downloaded and ready to be told to connect.
queueMicrotask(() => {
  send({ type: "loaded" });
});

self.addEventListener("message", (event: MessageEvent<ToWorker>) => {
  if (event.data.type === "open") void open(event.data);
  else void forward(event.data);
});
