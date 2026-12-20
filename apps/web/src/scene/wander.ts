/**
 * How a packet moves among the mix layers. Nothing here is a reading: the app knows a request is
 * waiting, not where it is, so these are ways of showing "somewhere in there", and they keep changing.
 * `s` is the place on the path (2 to 4 are the mix layers); `off` is how far to the side, -1 to 1.
 */
export type Spot = { s: number; off: number };

/** Seconds before a waiting packet changes its way of moving. */
export const DRIFT_S = 3.5;

const DRIFTS: readonly ((t: number, side: number) => Spot)[] = [
  // Back and forth through all three layers.
  (t, side) => ({ s: 3 - Math.cos(t * 0.9), off: side * (0.55 + 0.35 * Math.sin(t * 0.5)) }),
  // Round and round in one place.
  (t, side) => ({ s: 3 + side * 0.5 + 0.4 * Math.cos(t * 1.9), off: 0.85 * Math.sin(t * 1.9) }),
  // A figure of eight across the glass.
  (t, side) => ({ s: 3 + 0.9 * Math.sin(t * 0.8), off: side * 0.9 * Math.sin(t * 1.6) }),
  // Held at the edge of a layer, barely moving.
  (t, side) => ({ s: 3 - side * 0.8 + 0.08 * Math.sin(t * 2.4), off: side * 0.8 + 0.1 * Math.cos(t * 1.7) }),
];
/** Ways across for a packet that is passing through; `u` runs from 0 at the gateway to 1 at the exit. */
const ROUTES: readonly ((u: number) => number)[] = [
  (u) => Math.sin(Math.PI * u),
  (u) => Math.sin(Math.PI * 2 * u),
  (u) => Math.sin(Math.PI * u) * Math.cos(Math.PI * 3 * u),
];

const pick = <T>(list: readonly T[], n: number): T => list[n % list.length] as T;
const sideOf = (n: number) => (n % 2 ? -1 : 1);

export function drift(n: number, waited: number): Spot {
  return pick(DRIFTS, n + Math.floor(waited / DRIFT_S))(waited, sideOf(n));
}

export function route(n: number, s: number): number {
  if (s <= 1 || s >= 5) return 0;
  const size = 0.45 + 0.5 * ((n * 0.618034) % 1);
  return pick(ROUTES, Math.floor(n / 2))((s - 1) / 4) * size * sideOf(n);
}
