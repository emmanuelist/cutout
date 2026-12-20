import { parseEther } from "viem";

/** An amount typed by a person, in wei. Never passes through a floating-point number. */
export function readAmount(text: string): bigint | undefined {
  const typed = text.trim();
  return /^\d{1,9}(\.\d{1,18})?$/.test(typed) ? parseEther(typed) : undefined;
}
