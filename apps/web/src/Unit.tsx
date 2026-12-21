import type { ReactNode } from "react";

/** A long number may wrap; its unit ("test ETH") stays in one piece. */
export function unitWhole(amount: string): ReactNode {
  const at = amount.search(/\s/);
  if (at < 0) return amount;
  return (
    <>
      {amount.slice(0, at + 1)}
      <span className="unit">{amount.slice(at + 1)}</span>
    </>
  );
}
