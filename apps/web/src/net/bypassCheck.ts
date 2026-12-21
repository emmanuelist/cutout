// The routing report's live check: try to skip the tunnel, and show what the browser did about it.
/* eslint-disable no-restricted-globals -- this file opens a direct connection on purpose, to prove it is refused */
import { BSC_RPC } from "./probe";

/** What happened to a direct request. "sent" means the policy failed: the host saw your IP. */
export type BypassResult =
  | { kind: "refused"; directive: string }
  | { kind: "sent"; status: number }
  | { kind: "unclear" };

type Deps = { send: typeof fetch; events: Pick<Document, "addEventListener" | "removeEventListener"> };

/**
 * Sends one plain request straight to the BNB Chain RPC, outside the tunnel, and listens for the
 * browser's own report that its policy refused it. Only a refusal the browser reports counts as
 * blocked; an answer means a bypass, and anything else is shown as unclear, never as safe.
 */
export async function tryDirect(
  url = BSC_RPC,
  { send = fetch, events = document }: Partial<Deps> = {},
): Promise<BypassResult> {
  const origin = new URL(url).origin;
  let refused: string | undefined;
  const listen = (event: Event) => {
    const { blockedURI, effectiveDirective } = event as SecurityPolicyViolationEvent;
    if (blockedURI.startsWith(origin)) refused = effectiveDirective;
  };
  events.addEventListener("securitypolicyviolation", listen);
  try {
    const response = await send(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    return { kind: "sent", status: response.status };
  } catch {
    // The violation event is queued as a task, so it may land just after the fetch fails.
    await new Promise((resolve) => setTimeout(resolve, 50));
    return refused ? { kind: "refused", directive: refused } : { kind: "unclear" };
  } finally {
    events.removeEventListener("securitypolicyviolation", listen);
  }
}
