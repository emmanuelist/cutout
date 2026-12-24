import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RequestLog, type RequestOutcome } from "./net/requestLog";
import type { GatewayAttempt } from "./net/tunnel";
import { RoutingReport } from "./RoutingReport";

afterEach(cleanup);

const via = (attempts: readonly GatewayAttempt[] = []) => ({ attempts, subscribe: () => () => undefined });
const requests = () => within(screen.getByRole("table", { name: /Wallet requests/ }));
const direct = () => within(screen.getByRole("table", { name: /Direct connections/ }));

describe("RoutingReport", () => {
  it("shows a request as soon as it starts, then how it ended", () => {
    const log = new RequestLog();
    render(<RoutingReport log={log} via={via()} />);
    expect(screen.getByText(/No wallet requests yet/)).toBeTruthy();
    let done: (outcome: RequestOutcome) => void = () => undefined;
    act(() => {
      done = log.start("rpc.example", "POST");
    });
    const row = () => requests().getByRole("row", { name: /rpc\.example/ }).textContent;
    expect(row()).toContain("Waiting");
    act(() => {
      done({ kind: "answered", status: 200 });
    });
    expect(row()).toMatch(/Nym mixnet.*Answered 200.*\d\.\d\ss.*\d\d:\d\d:\d\d\sUTC/);
  });

  it("tells refused, failed and never-sent requests apart", () => {
    const log = new RequestLog();
    log.start("busy.example", "POST")({ kind: "answered", status: 429 });
    log.start("slow.example", "POST")({ kind: "failed", message: "No answer in time." });
    log.start("closed.example", "POST")({ kind: "not-sent" });
    render(<RoutingReport log={log} via={via()} />);
    const row = (name: RegExp) => requests().getByRole("row", { name }).textContent;
    expect(row(/busy/)).toContain("Refused 429");
    expect(row(/slow/)).toContain("No answer in time.");
    expect(row(/closed/)).toContain("Nothing left this page.");
    expect(row(/closed/)).not.toContain("Nym mixnet");
  });

  it("lists every gateway that was tried, including ones that failed", () => {
    const at = Date.UTC(2026, 11, 20, 13, 0, 0);
    const attempts = [
      { host: "one.example", at },
      { host: "two.example", at: at + 1_000 },
      { host: "one.example", at: at + 2_000 },
    ];
    render(<RoutingReport log={new RequestLog()} via={via(attempts)} />);
    expect(direct().getByRole("row", { name: /one\.example/ }).textContent).toMatch(/2 times, last at 13:00:02/);
    expect(direct().getByRole("row", { name: /two\.example/ }).textContent).toContain("13:00:01");
    expect(direct().getByRole("row", { name: /validator\.nymtech\.net/ }).textContent).toContain("3 times");
  });

  it("shows the newest requests first and the rest on request", () => {
    const log = new RequestLog();
    for (let i = 1; i <= 12; i++) log.start(`host-${String(i)}.example`, "GET");
    render(<RoutingReport log={log} via={via()} />);
    expect(requests().getAllByRole("rowheader")[0]?.textContent).toBe("host-12.example");
    expect(requests().getAllByRole("rowheader")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show all 12" }));
    expect(requests().getAllByRole("rowheader")).toHaveLength(12);
  });

  it("counts the reads that only keep the tunnel open, and lists them on request", () => {
    const log = new RequestLog();
    log.start("relayer.example", "POST")({ kind: "answered", status: 200 });
    for (let i = 0; i < 9; i++) log.start("rpc.example", "POST", true)({ kind: "answered", status: 200 });
    render(<RoutingReport log={log} via={via()} />);
    const names = () => requests().getAllByRole("rowheader").map(({ textContent }) => textContent);
    expect(names()).toEqual(["relayer.example"]);
    expect(screen.getByText(/keep the tunnel open/).textContent).toMatch(/rpc\.example 9 times, last at \d\d:\d\d:\d\d\sUTC/);
    fireEvent.click(screen.getByRole("button", { name: "Show all 10" }));
    expect(names().filter((name) => name.includes("rpc.example"))).toHaveLength(9);
    expect(names()[0]).toContain("keeps the tunnel open");
  });
});
