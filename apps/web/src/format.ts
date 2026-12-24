// Non-breaking spaces keep a number and its unit on one line.
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}\u00a0s`;
export const clock = (at: Date | number) => `${new Date(at).toISOString().slice(11, 19)}\u00a0UTC`;
/** A day and time to plan by, in UTC like every other time here. */
export const dateTime = (at: number) =>
  `${new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })}\u00a0UTC`;
export const count = (value: number | bigint) => value.toLocaleString("en-US");

/** Why the tunnel went down, in words a visitor can act on. */
export function plainReason(reason: string): string {
  if (reason === "exit_silent") return "the Nym exit stopped answering.";
  if (reason === "no_exit_answered") return "three Nym exits in a row did not answer.";
  if (reason === "nothing_came_back_with_cover") {
    return "nothing came back. Your connection may be too slow for constant cover traffic, so try without it.";
  }
  if (reason === "slept") return "this device or tab was asleep for more than a minute, so the Nym exit forgot it.";
  if (reason.startsWith("task_")) return "the Nym client stopped.";
  if (reason.includes("did not download")) return "the Nym client took too long to download.";
  if (/timed out|in time/i.test(reason)) return "no gateway answered in time.";
  return "it could not connect.";
}

/** A measured time: milliseconds under a second, else seconds to two places. */
export const millis = (ms: number) =>
  ms < 1000 ? `${String(Math.round(ms))}\u00a0ms` : `${(ms / 1000).toFixed(2)}\u00a0s`;

/**
 * Wei rounded to a few significant digits, for showing a fee without eighteen decimals. Integer
 * arithmetic only: the exact figure is still shown beside it, and nothing on the chain path uses this.
 */
export function roundWei(wei: bigint, digits = 2): bigint {
  const length = wei.toString().length;
  if (wei <= 0n || length <= digits) return wei;
  return nearest(wei, 10n ** BigInt(length - digits));
}

const nearest = (wei: bigint, step: bigint) => ((wei + step / 2n) / step) * step;

/** Wei rounded up to a few significant digits, for an amount that has to be enough. */
export function roundUp(wei: bigint, digits = 2): bigint {
  const step = 10n ** BigInt(Math.max(wei.toString().length - digits, 0));
  return ((wei + step - 1n) / step) * step;
}

/** An amount worked out from a price, for reading: four decimals, or two digits when it is under a thousandth. */
export const readable = (wei: bigint): bigint => (wei < 10n ** 15n ? roundWei(wei) : nearest(wei, 10n ** 14n));
