import type { RequestOutcome, RequestRecord } from "../net/requestLog";
import { REPLAY, REPLAY_SPEED } from "./replay";

export type Service = "rpc" | "asp" | "relayer";
export type SceneMode = "replay" | "opening" | "live" | "down";

/**
 * One request as a packet. `s` is its place on the path: 0 you, 1 entry gateway, 2 to 4 the mix
 * layers, 5 the exit, 6 the service. We know when a request left and when it was answered, not where
 * it is in between, so a waiting packet drifts among the mix layers until there is an answer.
 */
export type Flight = {
  id: number;
  service: Service;
  seed: number;
  s: number;
  waited: number;
  ending: "open" | "answered" | "failed" | "not-sent";
  fade: number;
};

const SPEED = 2.4;
const ENTER = 2;

export function serviceOf(host: string): Service {
  if (host.startsWith("bsc-rpc")) return "rpc";
  return host.startsWith("api-") ? "asp" : "relayer";
}

const endingOf = (outcome: RequestOutcome): Flight["ending"] =>
  outcome.kind === "waiting" ? "open" : outcome.kind === "answered" ? "answered" : outcome.kind;

export class Flights {
  list: Flight[] = [];
  /** 1 when a service has just answered, fading to 0. */
  readonly flash: Record<Service, number> = { rpc: 0, asp: 0, relayer: 0 };
  #seen = 0;
  #clock = 0;
  #next = 0;
  #replayEnds: { flight: Flight; at: number }[] = [];

  clear() {
    this.list = [];
    this.#replayEnds = [];
    this.#clock = 0;
    this.#next = 0;
    for (const key of ["rpc", "asp", "relayer"] as const) this.flash[key] = 0;
  }

  /** Takes in the request log: new requests take off, finished ones learn how they ended. */
  sync(records: readonly RequestRecord[]) {
    for (const { id, host, outcome } of records) {
      if (id > this.#seen) {
        this.#seen = id;
        if (outcome.kind === "waiting") this.#take(id, serviceOf(host));
      } else {
        const flight = this.list.find((f) => f.id === id);
        if (flight) flight.ending = endingOf(outcome);
      }
    }
  }

  replay(dt: number) {
    this.#clock += dt * REPLAY_SPEED;
    for (let row = REPLAY[this.#next]; row && row[0] <= this.#clock; row = REPLAY[this.#next]) {
      const flight = this.#take(-1 - this.#next, row[1]);
      this.#replayEnds.push({ flight, at: row[0] + row[3] / 1000 });
      this.#next++;
    }
    this.#replayEnds = this.#replayEnds.filter(({ flight, at }) => {
      if (at > this.#clock) return true;
      flight.ending = "answered";
      return false;
    });
    if (this.#next >= REPLAY.length && this.list.length === 0) this.clear();
  }

  step(dt: number) {
    for (const f of this.list) {
      if (f.ending === "failed" || f.ending === "not-sent") {
        if (f.ending === "failed" && f.s < ENTER) f.s = Math.min(ENTER, f.s + dt * SPEED);
        f.fade -= dt * 0.7;
      } else if (f.s < ENTER) f.s = Math.min(ENTER, f.s + dt * SPEED);
      else if (f.ending === "open") {
        f.waited += dt;
        f.s = 3 - Math.cos(f.waited * 0.8);
      } else {
        f.s += dt * SPEED;
        if (f.s >= 6) {
          this.flash[f.service] = 1;
          f.fade = 0;
        }
      }
    }
    this.list = this.list.filter((f) => f.fade > 0);
    for (const key of ["rpc", "asp", "relayer"] as const) this.flash[key] *= Math.exp(-dt * 2.2);
  }

  #take(id: number, service: Service): Flight {
    const seed = (Math.abs(id) * 0.618034) % 1;
    const flight: Flight = { id, service, seed, s: 0, waited: 0, ending: "open", fade: 1 };
    this.list.push(flight);
    return flight;
  }
}
