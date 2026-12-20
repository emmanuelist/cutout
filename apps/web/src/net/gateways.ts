// The Nym entry gateways Cutout may connect to. An entry gateway sees your IP and sealed packets,
// never the destination. The CSP allows these hosts and no other gateway, so the list is fixed at
// build time. Each is run by a different operator. Identities come from Nym's public directory
// (validator.nymtech.net, 2026-12-20) and each was tested with real requests.
export type Gateway = { host: string; identity: string };

export const GATEWAYS: readonly Gateway[] = [
  {
    host: "nym-gateway-01.swisscryptonodes.ch",
    identity: "9ngFADaYpT54F9i8iYFZLYR7SB7hrubsPArwpqe1RXQb",
  },
  {
    host: "mainnet-gateway2.nymte.ch",
    identity: "2BuMSfMW3zpeAjKXyKLhmY4QW1DXurrtSPEJ6CjX3SEh",
  },
  {
    host: "nym-exit.stockholm.unclelem.uk",
    identity: "9JbUTsV9QTCJVvfKiMa2BKMuCwPGW4WMcjVLQsCqvWGV",
  },
  {
    host: "nym-exit.ireland.nymtech.net.ar",
    identity: "HNw9Z6HqwuhUXrqx6CDWMLK2bGGhCaPTSsRRevLWGPXw",
  },
];

/** Nym's public directory. The client reads it directly, before any tunnel exists. */
export const NYM_DIRECTORY = "https://validator.nymtech.net";
