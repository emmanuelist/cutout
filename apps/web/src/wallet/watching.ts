import type { HTTPRequestOptions, IHTTPClient } from "../sdk";

/** Keeps the service's `hasMore`, which the SDK's answers leave out, so a cut-short list is seen. */
export class Watching implements IHTTPClient {
  hasMore = false;
  readonly #client: IHTTPClient;
  constructor(client: IHTTPClient) {
    this.#client = client;
  }
  async get<T>(url: string, options?: HTTPRequestOptions): Promise<T> {
    const answer = await this.#client.get<T>(url, options);
    this.hasMore = (answer as { hasMore?: unknown } | null)?.hasMore === true;
    return answer;
  }
  post<T>(url: string, body: unknown, options?: HTTPRequestOptions): Promise<T> {
    return this.#client.post<T>(url, body, options);
  }
  getBinary(url: string, options?: HTTPRequestOptions): Promise<Uint8Array> {
    return this.#client.getBinary(url, options);
  }
}
