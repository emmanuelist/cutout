import { useEffect, useState } from "react";
import type { Hex } from "viem";
import type { Deposited } from "./wallet/approvals";
import type { Links } from "./wallet/links";
import type { PaymentLink } from "./wallet/paymentLink";

/** Money this wallet has in the pool, from one deposit or one payment. */
export type Holding = { deposit: Deposited; held: bigint; approved: boolean };

/** Whether this money can pay that link: in the coin it asks for, and more of it, because the fee comes out of it too. */
export const covers = ({ amount, tokenId }: PaymentLink, { deposit: { note }, held }: Holding, worth: (units: bigint, tokenId: Hex) => bigint | undefined): boolean =>
  BigInt(note.tokenId) === BigInt(tokenId) && (worth(held, note.tokenId) ?? 0n) > amount;

/** Whether this wallet made the link itself. Worked out on this device, before anything is asked of anybody. */
export function useOwnLink(links: Links, link: PaymentLink | undefined): boolean {
  const [ours, setOurs] = useState<PaymentLink>();
  useEffect(() => {
    if (!link) return;
    let left = false;
    links.isOurs(link).then(
      (yes) => {
        if (yes && !left) setOurs(link);
      },
      // Then the same check stops the payment before anything is sent.
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [links, link]);
  return link !== undefined && ours === link;
}
