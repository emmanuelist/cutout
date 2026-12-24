import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApprovalStatus } from "./ApprovalStatus";
import { NetworkProvider } from "./network";
import type { PendingNote } from "./sdk";
import { Approvals } from "./wallet/approvals";
import { BSC } from "./wallet/networks";

afterEach(cleanup);

const HASH = `0x${"a1".repeat(32)}` as const;

describe("an approval check that gets no answer", () => {
  it("says how to get past a tunnel that is open but passes little on", async () => {
    const silent = () => Promise.reject(new Error("no answer"));
    const approvals = new Approvals({ chainRoot: silent, download: silent, computeRoot: silent, labelOf: silent });
    await approvals.check([{ hash: HASH, note: {} as PendingNote }]);
    render(
      <NetworkProvider value={BSC}>
        <ApprovalStatus hash={HASH} approvals={approvals} open wasPaid={false} onCheck={() => undefined} />
      </NetworkProvider>,
    );
    expect(screen.getByRole("status").textContent).toContain("close the tunnel and open it again");
  });
});
