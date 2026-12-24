import { describe, expect, it } from "vitest";
import { LIMIT, RequestLog } from "./requestLog";

describe("the request log", () => {
  it("lets go of keep-alive reads first, so a long idle does not push the wallet's requests out", () => {
    const log = new RequestLog();
    log.start("relayer.example", "POST");
    for (let i = 0; i < LIMIT; i++) log.start("rpc.example", "POST", true);
    log.start("asp.example", "GET");
    expect(log.records).toHaveLength(LIMIT);
    expect(log.records.filter(({ keepAlive }) => !keepAlive).map(({ host }) => host)).toEqual(["relayer.example", "asp.example"]);
  });

  it("lets go of the oldest request when there is nothing else to drop", () => {
    const log = new RequestLog();
    for (let i = 0; i <= LIMIT; i++) log.start(`host-${String(i)}.example`, "GET");
    expect(log.records).toHaveLength(LIMIT);
    expect(log.records[0]?.host).toBe("host-1.example");
  });
});
