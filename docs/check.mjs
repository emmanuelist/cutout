// Checks Cutout's main claims against the live site and the two chains, without trusting the README.
// It only reads. Node 20 or later, nothing to install:
//
//   node docs/check.mjs

const SITE = "https://cutout-zeta.vercel.app/";
const MAY_CONNECT_TO = [
  "'self'",
  "https://validator.nymtech.net",
  "wss://nym-gateway-01.swisscryptonodes.ch:9001",
  "wss://mainnet-gateway2.nymte.ch:9001",
  "wss://nym-exit.stockholm.unclelem.uk:9001",
  "wss://nym-exit.ireland.nymtech.net.ar:9001",
];

// Each relayer's address is the one 0xbow's relayer gives as its own (`relayerAddress` in its /v1/details, 2026-12-25).
const TRANSACTIONS = [
  {
    title: "A private withdrawal with real money on BNB Chain (E-024)",
    hash: "0x5cffc8e5a524fb59c479e7c53f83e01ff773ec36d77840ba85d82a9bf25cadb6",
    servers: ["https://bsc-dataseed.bnbchain.org", "https://bsc-dataseed1.defibit.io", "https://bnb.api.onfinality.io/public"],
    relayer: "0x9e2f1b234953f46c6091636290e9035618ea3c07",
    // Who made the deposit is public: https://bscscan.com/tx/0xd2e2ac26108ffc647300ad97c64c6c92c05ea2fe48e5aea627ca08fe5b1a3f6d
    absent: { "the depositor": "0x09f084774f92d77d2fad8655361160b3b2f2f1e8" },
  },
  {
    title: "One person pays another on Sepolia, a test network: the payment in the video (E-035)",
    hash: "0x78f2f62d009d08de386591e8a3160270a05725799d270b858876e8d0b6c417f8",
    servers: ["https://rpc.sepolia.ethpandaops.io", "https://sepolia.gateway.tenderly.co", "https://sepolia.drpc.org"],
    relayer: "0x4ba5ff376865b370790a56276c63e7984dcff1f7",
    absent: {
      "the payer": "0x99d963f0caa8ad2e754e5ab8ac4c90983be24a98",
      "the person paid": "0x98be0e814672bd1801e6d1b51315ff2520a2abd7",
      "the amount, 0.001 test ETH": `0x${(10n ** 15n).toString(16)}`,
    },
  },
];

let failed = false;
function say(ok, words) {
  failed ||= !ok;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${words}`);
}

async function ask(server, method, hash) {
  const answer = await fetch(server, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [hash] }),
    signal: AbortSignal.timeout(20_000),
  });
  return (await answer.json()).result;
}

/** The transaction and its receipt from the first server that still has both. */
async function read({ hash, servers }) {
  for (const server of servers) {
    try {
      const [sent, receipt] = await Promise.all(["eth_getTransactionByHash", "eth_getTransactionReceipt"].map((method) => ask(server, method, hash)));
      if (sent && receipt) return { server, sent, receipt };
    } catch {
      // The next server may answer.
    }
  }
  return undefined;
}

console.log("\nWhat the browser lets the wallet page connect to");
const policy = (await fetch(SITE, { signal: AbortSignal.timeout(20_000) })).headers.get("content-security-policy") ?? "";
const allowed = /connect-src ([^;]*)/.exec(policy)?.[1]?.split(" ") ?? [];
say(allowed.length > 0 && allowed.every((source) => MAY_CONNECT_TO.includes(source)), "only this site, Nym's directory and four Nym entry gateways");
say(policy !== "" && !/publicnode|0xbow|run\.app/.test(policy), "not BNB Chain's RPC, 0xbow's approval service or its relayer: the wallet reaches those over Nym");

for (const transaction of TRANSACTIONS) {
  console.log(`\n${transaction.title}\n  ${transaction.hash}`);
  const found = await read(transaction);
  if (!found) {
    say(false, "no server answered with this transaction. Raw copies are in docs/evidence/");
    continue;
  }
  const { server, sent, receipt } = found;
  const text = JSON.stringify([sent, receipt]).toLowerCase();
  const count = (hex) => text.split(hex.slice(2)).length - 1;
  console.log(`  read from ${new URL(server).host}`);
  say(receipt.status === "0x1", `succeeded, in block ${Number(receipt.blockNumber).toLocaleString("en-US")}`);
  say(sent.from.toLowerCase() === transaction.relayer && count(transaction.relayer) > 0, `sent by 0xbow's relayer, whose address is in it ${count(transaction.relayer)} times`);
  for (const [who, hex] of Object.entries(transaction.absent)) say(count(hex) === 0, `searched for ${who}: ${count(hex)} found`);
}

console.log(failed ? "\nSomething did not check out.\n" : "\nAll of it checks out.\n");
process.exitCode = failed ? 1 : 0;
