// What the routed fetch did, recorded by the routed fetch itself. Hosts and methods only: no
// paths, bodies or answers, because those can identify a withdrawal.
export type RequestOutcome =
  | { kind: "waiting" }
  | { kind: "answered"; status: number }
  | { kind: "failed"; message: string }
  | { kind: "not-sent" };

export type RequestRecord = {
  id: number;
  host: string;
  method: string;
  route: "nym";
  startedAt: number;
  ms: number | undefined;
  outcome: RequestOutcome;
};

/** Older requests are dropped past this many. The report says so when it happens. */
export const LIMIT = 500;

export class RequestLog {
  #records: readonly RequestRecord[] = [];
  #nextId = 1;
  readonly #listeners = new Set<() => void>();

  get records(): readonly RequestRecord[] {
    return this.#records;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Adds a request and returns the function that records how it ended. */
  readonly start = (host: string, method: string): ((outcome: RequestOutcome) => void) => {
    const record: RequestRecord = {
      id: this.#nextId++,
      host,
      method,
      route: "nym",
      startedAt: Date.now(),
      ms: undefined,
      outcome: { kind: "waiting" },
    };
    this.#update([...this.#records, record].slice(-LIMIT));
    return (outcome) => {
      const ms = Date.now() - record.startedAt;
      this.#update(this.#records.map((r) => (r.id === record.id ? { ...r, ms, outcome } : r)));
    };
  };

  #update(records: readonly RequestRecord[]) {
    this.#records = records;
    for (const listener of this.#listeners) listener();
  }
}

export const requestLog = new RequestLog();
