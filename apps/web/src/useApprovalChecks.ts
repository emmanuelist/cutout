import { useEffect, useSyncExternalStore } from "react";
import type { Approvals, Deposited } from "./wallet/approvals";

const LOOK_AGAIN_MS = 60_000;

/** Checks now, then every minute while any of these deposits is still waiting. */
export function useApprovalChecks(approvals: Approvals, deposits: readonly Deposited[], on: boolean) {
  const { answers } = useSyncExternalStore(approvals.subscribe, () => approvals.state);
  const waiting = deposits.some(({ hash }) => !answers.get(hash)?.approved);
  const which = deposits.map(({ hash }) => hash).join();
  useEffect(() => {
    if (!on || !waiting) return;
    const look = () => {
      if (!document.hidden) void approvals.check(deposits);
    };
    look();
    const timer = setInterval(look, LOOK_AGAIN_MS);
    return () => {
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `which` stands for the deposits, a new array on every render
  }, [approvals, on, waiting, which]);
}
