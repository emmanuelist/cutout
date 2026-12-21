import { count, roundWei } from "./format";
import { useNetwork } from "./network";

/** A fee, rounded for reading, with the exact amount in wei beside it. */
export function Fee({ wei }: { wei: bigint }) {
  const { amount: eth } = useNetwork();
  const shown = roundWei(wei);
  if (shown === wei) return <>{eth(wei)}</>;
  return (
    <>
      about {eth(shown)} <small className="exact">exactly {count(wei)}&nbsp;wei</small>
    </>
  );
}
