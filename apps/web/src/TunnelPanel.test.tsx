import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fakeScreen } from "./awake.fixture";
import { LatestBlock } from "./net/probe";
import { RequestLog } from "./net/requestLog";
import type { TunnelState } from "./net/tunnel";
import { TunnelControl, TunnelFacts } from "./TunnelPanel";

afterEach(cleanup);

const gateway = { host: "gateway.example", identity: "one" };
const via = (state: TunnelState) => ({
  state,
  subscribe: () => () => undefined,
  open: () => Promise.resolve(),
  close: () => undefined,
});
const answering = (block: string) => ({
  send: () =>
    Promise.resolve({
      status: 200,
      statusText: "",
      headers: [],
      body: new Uint8Array(new TextEncoder().encode(`{"result":"${block}"}`)).buffer,
    }),
});

it("keeps a phone's screen on while the tunnel opens, and not once it is open", async () => {
  const phone = fakeScreen();
  const { rerender } = render(<TunnelControl via={via({ phase: "opening", step: "loading", gateway, cover: "light", startedAt: 0 })} />);
  await act(() => Promise.resolve());
  expect(phone.keptOn()).toBe(1);
  rerender(<TunnelControl via={via({ phase: "open", gateway, cover: "light", openedInMs: 21_000 })} />);
  await act(() => Promise.resolve());
  expect(phone.keptOn()).toBe(0);
});

describe("the connection panel", () => {
  const open = via({ phase: "open", gateway, cover: "light", openedInMs: 21_000 });
  const block = () => screen.getByText(/Latest BNB Chain block/).nextElementSibling?.textContent;

  it("shows the newest block the tunnel has read, and says when", async () => {
    const latest = new LatestBlock(new RequestLog());
    render(<TunnelFacts via={open} latest={latest} />);
    await act(() => latest.ask(answering("0x10"), "opening"));
    expect(block()).toMatch(/^16 at \d\d:\d\d:\d\d\sUTC, in\s\d\.\d\ss$/);
    await act(() => latest.ask(answering("0x11"), "keep-alive"));
    expect(block()).toMatch(/^17 at /);
  });

  it("says it is waiting for a block, never that there is no answer, when a working tunnel has not read one", () => {
    render(<TunnelFacts via={open} latest={new LatestBlock(new RequestLog())} />);
    expect(block()).toMatch(/^Not read yet/);
    expect(screen.queryByText(/No answer/)).toBeNull();
  });
});

describe("the tunnel control", () => {
  const says = (state: TunnelState) => {
    render(<TunnelControl via={via(state)} />);
    return screen.getByRole("status").textContent;
  };

  it("says what it is waiting for while a new exit is tested", () => {
    const text = says({ phase: "opening", step: "checking", gateway, cover: "light", startedAt: Date.now() });
    expect(text).toMatch(/Connected through gateway\.example\. Waiting for a first answer/);
  });

  it.each([
    ["slept", /asleep for more than a minute/],
    ["no_exit_answered", /three Nym exits in a row did not answer/],
    ["nothing_came_back_with_cover", /too slow for constant cover traffic/],
    ["exit_silent", /the Nym exit stopped answering/],
  ])("explains a tunnel that is down because of %s", (reason, words) => {
    expect(says({ phase: "down", reason })).toMatch(words);
  });
});
