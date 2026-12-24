import { requestLog, type RequestLog, type RequestOutcome } from "./requestLog";
import { RequestInterrupted, tunnel, TunnelNotOpen, type Tunnel, type TunnelResponse } from "./tunnel";

export const DEFAULT_TIMEOUT_MS = 90_000;
const NULL_BODY = new Set([204, 205, 304]);

/**
 * The one way out of Cutout. Every request to another host goes through the Nym tunnel, or is not
 * sent at all; there is no fallback. Each one is recorded in the request log.
 */
export function createRoutedFetch(
  via: Pick<Tunnel, "send">,
  log: RequestLog,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  keepAlive = false,
): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== "https:") throw new TypeError(`Refused: ${url.protocol} is not encrypted`);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const headers = Object.fromEntries(new Headers(init?.headers ?? request?.headers));
    const body = await readBody(init?.body ?? (request?.body ? await request.arrayBuffer() : null));
    const caller = init?.signal ?? request?.signal;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;

    const attempt = async (): Promise<{ response: TunnelResponse } | { error: unknown; ms: number }> => {
      const started = performance.now();
      const done = log.start(url.host, method, keepAlive);
      try {
        const response = await via.send({ url: url.href, method, headers, body }, signal);
        done({ kind: "answered", status: response.status });
        return { response };
      } catch (error) {
        const ms = performance.now() - started;
        done(outcomeOf(error, ms));
        return { error, ms };
      }
    };

    let result = await attempt();
    // A pooled connection the server already closed fails at once, before the request is written.
    // That is the only failure safe to repeat: any other may have reached the server.
    if ("error" in result && isStaleConnection(result.error, result.ms)) {
      result = await attempt();
    }
    if ("error" in result) throw result.error;
    const { status, statusText, headers: answered, body: bytes } = result.response;
    return new Response(NULL_BODY.has(status) ? null : bytes, { status, statusText, headers: answered });
  };
}

const isStaleConnection = (error: unknown, ms: number) =>
  ms < 1_000 && error instanceof Error && error.message.includes("operation was canceled");

// Only our own words reach the log: the Nym client's messages can contain the full address.
function outcomeOf(error: unknown, ms: number): RequestOutcome {
  if (error instanceof TunnelNotOpen) return { kind: "not-sent" };
  if (error instanceof DOMException && error.name === "AbortError") return { kind: "not-sent" };
  if (error instanceof RequestInterrupted) return { kind: "failed", message: error.message };
  if (error instanceof Error && error.message.includes("timed out")) {
    return { kind: "failed", message: "No answer in time. The request may still have gone through." };
  }
  return {
    kind: "failed",
    message: isStaleConnection(error, ms)
      ? "The connection had already closed, so the request never left."
      : "The tunnel could not complete it. The request may still have gone through.",
  };
}

async function readBody(body: BodyInit | null): Promise<string | Uint8Array | undefined> {
  if (body === null) return undefined;
  if (typeof body === "string") return body;
  return new Uint8Array(await new Response(body).arrayBuffer());
}

export const routedFetch = createRoutedFetch(tunnel, requestLog);
