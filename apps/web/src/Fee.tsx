import type { Hex } from "viem";
import { count, roundWei } from "./format";
import { useMoney } from "./money";
import { unitWhole } from "./Unit";
import { NATIVE } from "./wallet/networks";

/** A fee, rounded for reading, with the exact amount beside it. One taken from the pool may be in shares. */
export function Fee({ wei, of = NATIVE }: { wei: bigint; of?: Hex }) {
  const { coin, worth, amount, shares } = useMoney();
  const inShares = coin(of)?.vault !== undefined;
  const fee = worth(wei, of);
  if (fee === undefined) return unitWhole(shares(wei, of));
  const shown = roundWei(fee);
  if (shown === wei) return unitWhole(amount(wei, of));
  return (
    <>
      about {unitWhole(amount(shown, of))} <small className="exact">exactly {inShares ? unitWhole(shares(wei, of)) : <>{count(wei)}&nbsp;wei</>}</small>
    </>
  );
}
