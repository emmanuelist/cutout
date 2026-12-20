import { describe, expect, it } from "vitest";
import { RequestLog } from "../net/requestLog";
import { caption } from "./caption";
import { Flights } from "./flights";

const run = (flights: Flights, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.02) flights.step(0.02);
};

describe("packets in the scene", () => {
  it("keeps an unanswered request inside the mix layers, however long it takes", () => {
    const log = new RequestLog();
    const flights = new Flights();
    log.start("bsc-rpc.publicnode.com", "POST");
    flights.sync(log.records);
    for (let i = 0; i < 60; i++) {
      run(flights, 1);
      expect(flights.list[0]?.s).toBeGreaterThan(0);
      expect(flights.list[0]?.s).toBeLessThanOrEqual(4);
    }
    expect(flights.flash.rpc).toBe(0);
  });

  it("reaches the service that was asked only once it has answered", () => {
    const log = new RequestLog();
    const flights = new Flights();
    const done = log.start("api-v2.0xbow.io", "GET");
    flights.sync(log.records);
    run(flights, 3);
    done({ kind: "answered", status: 200 });
    flights.sync(log.records);
    let lit = 0;
    for (let i = 0; i < 200; i++) {
      flights.step(0.02);
      lit = Math.max(lit, flights.flash.asp);
    }
    expect(lit).toBeGreaterThan(0.9);
    expect(flights.flash.rpc).toBe(0);
    expect(flights.list).toEqual([]);
  });

  it.each(["failed", "not-sent"] as const)("never reaches a service when %s", (kind) => {
    const log = new RequestLog();
    const flights = new Flights();
    const done = log.start("bsc-rpc.publicnode.com", "POST");
    flights.sync(log.records);
    done(kind === "failed" ? { kind, message: "" } : { kind });
    flights.sync(log.records);
    run(flights, 4);
    expect(flights.flash.rpc).toBe(0);
    expect(flights.list).toEqual([]);
  });

  it("leaves no light behind when the tunnel's state changes", () => {
    const flights = new Flights();
    for (let i = 0; i < 100; i++) {
      flights.replay(0.02);
      flights.step(0.02);
    }
    flights.clear();
    expect(flights.list).toEqual([]);
    expect(flights.flash).toEqual({ rpc: 0, asp: 0, relayer: 0 });
  });
});

describe("the caption", () => {
  it("counts the user's own requests when live, and says so when it is a replay", () => {
    const log = new RequestLog();
    expect(caption("live", log.records)).toBe("Live: your own requests");
    log.start("a.example", "GET");
    log.start("b.example", "GET")({ kind: "answered", status: 200 });
    expect(caption("live", log.records)).toBe("Live: your own requests. 1 waiting, 1 answered.");
    expect(caption("replay", log.records)).toMatch(/^Replay at 4× speed/);
  });
});
