import { describe, expect, it } from "vitest";
import { oneDownloadAtATime } from "./downloads";

describe("large downloads", () => {
  it("run one after another, and a failed one does not stop the next", async () => {
    const order: string[] = [];
    let finishFirst = (): void => undefined;
    const first = oneDownloadAtATime(
      () =>
        new Promise<void>((_resolve, reject) => {
          order.push("first starts");
          finishFirst = () => {
            order.push("first fails");
            reject(new Error("timed out"));
          };
        }),
    );
    const second = oneDownloadAtATime(() => {
      order.push("second starts");
      return Promise.resolve("arrived");
    });
    await Promise.resolve();
    expect(order).toEqual(["first starts"]);
    finishFirst();
    await expect(first).rejects.toThrow("timed out");
    expect(await second).toBe("arrived");
    expect(order).toEqual(["first starts", "first fails", "second starts"]);
  });
});
