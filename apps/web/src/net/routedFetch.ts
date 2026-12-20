import { requestLog, type RequestLog } from "./requestLog";
import { tunnel, TunnelNotOpen, type Tunnel, type TunnelResponse } from "./tunnel";

export const DEFAULT_TIMEOUT_MS = 90_000;
const NULL_BODY = new Set([204, 205, 304]);

/**
 * The one way out of Cutout. Every request to another host goes through the Nym tunnel, or is not
 * sent at all; there is no fallback. Each one is recorded in the request log.
 */
export function createRoutedFetch(via: Pick<Tunnel, "send">, log: RequestLog): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== "https:") throw new TypeError(`Refused: ${url.protocol} is not encrypted`);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const headers = Object.fromEntries(new Headers(init?.headers ?? request?.headers));
    const body = await readBody(init?.body ?? (request?.body ? await request.arrayBuffer() : null));
    const caller = init?.signal ?? request?.signal;
    const timeout = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;

    const attempt = async (): Promise<{ response: TunnelResponse } | { error: unknown; ms: number }> => {
      const started = performance.now();
      const done = log.start(url.host, method);
      try {
        const response = await via.send({ url: url.href, method, headers, body }, signal);
        done({ kind: "answered", status: response.status });
        return { response };
      } catch (error) {
        done(
          error instanceof TunnelNotOpen
            ? { kind: "not-sent" }
            : { kind: "failed", message: error instanceof Error ? error.message : String(error) },
        );
        return { error, ms: performance.now() - started };
      }
    };

    let result = await attempt();
    // A pooled connection the server already closed fails at once, before the request is written.
    // That is the only failure safe to repeat: any other may have reached the server.
    if ("error" in result && result.ms < 1_000 && isStaleConnection(result.error)) {
      result = await attempt();
    }
    if ("error" in result) throw result.error;
    const { status, statusText, headers: answered, body: bytes } = result.response;
    return new Response(NULL_BODY.has(status) ? null : bytes, { status, statusText, headers: answered });
  };
}

const isStaleConnection = (error: unknown) =>
  error instanceof Error && error.message.includes("operation was canceled");

async function readBody(body: BodyInit | null): Promise<string | Uint8Array | undefined> {
  if (body === null) return undefined;
  if (typeof body === "string") return body;
  return new Uint8Array(await new Response(body).arrayBuffer());
}

export const routedFetch = createRoutedFetch(tunnel, requestLog);
