import { it } from "vitest";
import { BSC } from "../src/wallet/networks";
import { rehearse } from "./rehearsal";

it("one person pays another in BNB, and both end with their money out of the pool", async () => {
  await rehearse(BSC.coins[0], { deposit: "0.02", asks: "0.007", takes: "0.005" });
});
