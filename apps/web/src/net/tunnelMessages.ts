export type ToWorker =
  | { type: "open"; gateway: string; clientId: string; cover: "full" | "light"; timeoutMs: number }
  | {
      type: "fetch";
      id: number;
      url: string;
      method: string;
      headers: Record<string, string>;
      body: string | Uint8Array | undefined;
    };

export type FromWorker =
  | { type: "loaded" }
  | { type: "open" }
  | { type: "down"; reason: string }
  /** Every couple of seconds while open, with the worker's own clock. */
  | { type: "tick"; at: number }
  | {
      type: "response";
      id: number;
      status: number;
      statusText: string;
      headers: [string, string][];
      body: ArrayBuffer;
    }
  | { type: "error"; id: number; message: string };
