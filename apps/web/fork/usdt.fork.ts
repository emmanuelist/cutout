import { it } from "vitest";
import { BSC } from "../src/wallet/networks";
import { rehearse } from "./rehearsal";

it("one person pays another in USDT, and both end with their money out of the pool", async () => {
  await rehearse(BSC.coins[1] ?? BSC.coins[0], { deposit: "20", asks: "7", takes: "5" });
});
