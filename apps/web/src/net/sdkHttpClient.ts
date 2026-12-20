import {
  HTTPRequestFailed,
  HTTPResponseError,
  type HTTPRequestOptions,
  type IHTTPClient,
} from "../sdk";
import { DEFAULT_TIMEOUT_MS, routedFetch } from "./routedFetch";

// The SDK's own HTTPClient calls the browser's fetch, which would skip the tunnel. This one uses
// the routed fetch. It never retries: a relay request that timed out may have gone through.
export class RoutedHttpClient implements IHTTPClient {
  readonly #fetch: typeof fetch;

  readonly #timeoutMs: number;

  constructor(fetchFn: typeof fetch = routedFetch, timeoutMs = DEFAULT_TIMEOUT_MS) {
    this.#fetch = fetchFn;
    this.#timeoutMs = timeoutMs;
  }

  async get<T>(url: string, options?: HTTPRequestOptions): Promise<T> {
    return (await (await this.#request(url, { method: "GET" }, options)).json()) as T;
  }

  async post<T>(url: string, body: unknown, options?: HTTPRequestOptions): Promise<T> {
    const init = { method: "POST", body: JSON.stringify(body) };
    return (await (await this.#request(url, init, options)).json()) as T;
  }

  async getBinary(url: string, options?: HTTPRequestOptions): Promise<Uint8Array> {
    const response = await this.#request(url, { method: "GET" }, options);
    return new Uint8Array(await response.arrayBuffer());
  }

  async #request(url: string, init: RequestInit, options?: HTTPRequestOptions): Promise<Response> {
    const timeout = AbortSignal.timeout(options?.timeout ?? this.#timeoutMs);
    const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await this.#fetch(url, {
        ...init,
        headers: { "Content-Type": "application/json", ...options?.headers },
        signal,
      });
    } catch (error) {
      throw new HTTPRequestFailed(error instanceof Error ? error.message : String(error));
    }
    if (!response.ok) {
      throw new HTTPResponseError(response.status, response.statusText, await response.text());
    }
    return response;
  }
}
