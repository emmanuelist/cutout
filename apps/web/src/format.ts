// Non-breaking spaces keep a number and its unit on one line.
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}\u00a0s`;
export const clock = (at: Date | number) => `${new Date(at).toISOString().slice(11, 19)}\u00a0UTC`;
export const count = (value: number | bigint) => value.toLocaleString("en-US");
