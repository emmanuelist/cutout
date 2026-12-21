// Non-breaking spaces keep a number and its unit on one line.
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}\u00a0s`;
export const clock = (at: Date | number) => `${new Date(at).toISOString().slice(11, 19)}\u00a0UTC`;
export const count = (value: number | bigint) => value.toLocaleString("en-US");

/** Why the tunnel went down, in words a visitor can act on. */
export function plainReason(reason: string): string {
  if (reason === "exit_silent") return "the Nym exit stopped answering.";
  if (reason.startsWith("task_")) return "the Nym client stopped.";
  if (reason.includes("did not download")) return "the Nym client took too long to download.";
  if (/timed out|in time/i.test(reason)) return "no gateway answered in time.";
  return "it could not connect.";
}

/** A measured time: milliseconds under a second, else seconds to two places. */
export const millis = (ms: number) =>
  ms < 1000 ? `${String(Math.round(ms))}\u00a0ms` : `${(ms / 1000).toFixed(2)}\u00a0s`;
