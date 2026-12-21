import { useState, type ReactNode } from "react";

const WIDE = "(width >= 60rem)";

/**
 * Where a figure came from, always shown, with the chain's details folded under it. Open from the start
 * where there is room; on a phone it folds, so the step's action is not pushed off the screen.
 */
export function Proof({ says, children }: { says: ReactNode; children: ReactNode }) {
  const [wide] = useState(() => typeof matchMedia === "function" && matchMedia(WIDE).matches);
  return (
    <details className="proof" open={wide}>
      <summary>{says}</summary>
      {children}
    </details>
  );
}
