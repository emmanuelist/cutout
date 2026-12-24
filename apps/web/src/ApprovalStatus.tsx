import { useSyncExternalStore } from "react";
import type { Hex } from "viem";
import { Elapsed } from "./Elapsed";
import { clock } from "./format";
import { useNetwork } from "./network";
import type { ApprovalFailure, Approvals } from "./wallet/approvals";

type Props = {
  hash: Hex;
  approvals: Approvals;
  open: boolean;
  /** The money came through a payment link, so what 0xbow approves is the payer's deposit. */
  wasPaid: boolean;
  onCheck: () => void;
};

/** What is known about one deposit's approval. Never calls an unfinished check an answer. */
export function ApprovalStatus({ hash, approvals, open, wasPaid, onCheck }: Props) {
  const { network, say } = useNetwork();
  const { answers, checking, failure } = useSyncExternalStore(approvals.subscribe, () => approvals.state);
  const answer = answers.get(hash);

  if (answer?.approved) {
    return (
      <div role="status" className="approval" data-state="approved">
        <h4 className="approved">Approved by 0xbow.</h4>
        <p>
          {wasPaid ? "The deposit it was paid from" : "It"} is on 0xbow’s list, and the contracts on {network.name}{" "}
          confirm that list. Checked at {clock(answer.checkedAt)}.
        </p>
      </div>
    );
  }
  if (!open) {
    return (
      <div role="status" className="approval" data-state="closed">
        <h4>Approval not checked.</h4>
        <p>Open the tunnel to check whether 0xbow has approved it.</p>
      </div>
    );
  }
  if (answer) {
    return (
      <div role="status" className="approval" data-state="waiting">
        <h4>{wasPaid ? "Not on the approved list now." : "Not approved yet."}</h4>
        <p>
          {wasPaid
            ? "The deposit it was paid from is not on 0xbow’s list, so it cannot be withdrawn privately now."
            : "0xbow reviews each deposit before it can be withdrawn privately, which can take an hour or more."}{" "}
          Cutout looks again every minute while this page is open. Last answer at {clock(answer.checkedAt)}.
        </p>
        {failure && !checking && <p>{say(FAILURES[failure])}</p>}
      </div>
    );
  }
  if (failure && !checking) {
    return (
      <div role="status" className="approval" data-state="failed">
        <h4 className="bad">Approval not checked.</h4>
        <p>{say(FAILURES[failure])}</p>
        <button type="button" className="quiet" onClick={onCheck}>
          Check again
        </button>
      </div>
    );
  }
  return (
    <div role="status" className="approval" data-state="checking">
      <h4>Checking approval…</h4>
      <p>
        Cutout downloads 0xbow’s whole list, {network.sizes.approvals}, and looks on this device. Asking about
        your deposit alone would show which one is yours. {checking && <Elapsed since={checking.startedAt} />}
      </p>
    </div>
  );
}

const FAILURES: Record<ApprovalFailure, string> = {
  unreachable:
    "The latest check did not finish: 0xbow or {chain} did not answer through the tunnel. If that keeps happening, close the tunnel and open it again.",
  refused:
    "The latest list does not match the one {chain} knows, so Cutout did not use it. It may have changed during the download.",
};
