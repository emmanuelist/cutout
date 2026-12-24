import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAwake } from "./awake";
import { fakeScreen } from "./awake.fixture";

afterEach(cleanup);
const settled = () => act(() => Promise.resolve());

it("keeps the screen on while there is work, and lets it go dark after", async () => {
  const phone = fakeScreen();
  const { rerender } = renderHook(({ work }) => { useAwake(work); }, { initialProps: { work: false } });
  await settled();
  expect(phone.keptOn()).toBe(0);
  rerender({ work: true });
  await settled();
  expect(phone.keptOn()).toBe(1);
  rerender({ work: false });
  await settled();
  expect(phone.keptOn()).toBe(0);
});

it("asks again when the page is back in view, because the browser lets go when it is hidden", async () => {
  const phone = fakeScreen();
  const { unmount } = renderHook(() => { useAwake(true); });
  await settled();
  phone.hide();
  await settled();
  expect(phone.keptOn()).toBe(0);
  phone.show();
  await settled();
  expect(phone.keptOn()).toBe(1);
  unmount();
  await settled();
  expect(phone.keptOn()).toBe(0);
  phone.show();
  await settled();
  expect(phone.keptOn()).toBe(0);
});

it("lets go when the work ended before the browser answered", async () => {
  const phone = fakeScreen();
  const { unmount } = renderHook(() => { useAwake(true); });
  unmount();
  await settled();
  expect(phone.asked()).toBe(1);
  expect(phone.keptOn()).toBe(0);
});

it("does without where the browser refuses, or has no such thing", async () => {
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  const phone = fakeScreen({ refuses: true });
  renderHook(() => { useAwake(true); });
  await settled();
  expect(phone.asked()).toBe(1);
  phone.remove();
  expect(() => renderHook(() => { useAwake(true); })).not.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(unhandled).not.toHaveBeenCalled();
  process.off("unhandledRejection", unhandled);
});
