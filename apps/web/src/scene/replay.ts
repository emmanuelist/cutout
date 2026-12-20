import type { Service } from "./flights";

/**
 * The requests of a real withdrawal on Sepolia through Nym, 2026-12-20 10:37:11 UTC, from
 * spikes/sepolia-gate/run8.log: seconds after the first, service, status, milliseconds taken.
 */
export const REPLAY_STARTED = Date.UTC(2026, 11, 20, 10, 37, 11);
export const REPLAY_SPEED = 4;
export const REPLAY: readonly (readonly [number, Service, number, number])[] = [
  [0, "relayer", 201, 3351],
  [3, "rpc", 200, 623],
  [4, "rpc", 200, 674],
  [5, "rpc", 200, 752],
  [5, "asp", 200, 1389],
  [5, "rpc", 200, 1531],
  [5, "rpc", 200, 3828],
  [13, "relayer", 202, 2150],
  [15, "rpc", 200, 904],
  [16, "rpc", 200, 676],
  [17, "rpc", 200, 809],
  [18, "rpc", 200, 603],
  [18, "rpc", 200, 3000],
  [21, "rpc", 200, 743],
  [28, "rpc", 200, 717],
  [32, "rpc", 200, 630],
  [37, "rpc", 200, 738],
  [42, "rpc", 200, 778],
  [47, "rpc", 200, 29202],
  [51, "rpc", 200, 844],
  [52, "rpc", 200, 997],
  [53, "rpc", 200, 4241],
  [57, "rpc", 200, 3132],
];
