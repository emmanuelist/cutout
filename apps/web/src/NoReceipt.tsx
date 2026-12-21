import { useNetwork } from "./network";

/** Whether receipts are being read now, whether the last read went unanswered, and how to read again. */
export type ReceiptRead = { reading: boolean; failed: boolean; again: () => void };

/** A receipt not read yet: being read, unanswered (with a way to read again), or not mined yet. */
export function NoReceipt({ open, read }: { open: boolean; read: ReceiptRead }) {
  const { network } = useNetwork();
  if (!open) return <p>Open the tunnel to read its receipt from {network.name}.</p>;
  if (read.reading) return <p>Reading its receipt from {network.name}…</p>;
  return (
    <>
      <p role={read.failed ? "alert" : undefined} className={read.failed ? "bad" : undefined}>
        {read.failed
          ? `${network.name} did not answer through the tunnel. Read it again, or close the tunnel and open it again.`
          : `${network.name} has no receipt for it yet.`}
      </p>
      <button type="button" className="quiet" onClick={read.again}>
        Read again
      </button>
    </>
  );
}
