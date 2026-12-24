import { expect, it } from "vitest";
import type { EventSnapshot } from "../sdk";
import { copiesOf, type History } from "./networkHistory";

const copy = (generatedAt: string) => ({ generatedAt }) as EventSnapshot;
const HISTORY: History = {
  saved: () => Promise.resolve(copy("2026-12-24T10:00:00Z")),
  download: () => Promise.resolve(copy("2026-12-24T12:00:00Z")),
};
const inTurn = (history: History, since?: number) => Promise.all(copiesOf(history, since).map(async (get) => (await get())?.generatedAt));

it("tries the copy on this device before downloading, unless an attempt has failed since it was made", async () => {
  expect(await inTurn(HISTORY)).toEqual(["2026-12-24T10:00:00Z", "2026-12-24T12:00:00Z"]);
  expect(await inTurn(HISTORY, Date.parse("2026-12-24T09:59:00Z") / 1000)).toEqual(["2026-12-24T10:00:00Z", "2026-12-24T12:00:00Z"]);
  expect(await inTurn(HISTORY, Date.parse("2026-12-24T10:01:00Z") / 1000)).toEqual([undefined, "2026-12-24T12:00:00Z"]);
  expect(await inTurn({ ...HISTORY, saved: () => Promise.reject(new Error("full")) })).toEqual([undefined, "2026-12-24T12:00:00Z"]);
});
