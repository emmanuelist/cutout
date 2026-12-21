import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Proof } from "./Proof";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = (wide: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide, media: query }));

describe("Proof", () => {
  it("folds the chain's details on a phone, keeping where they came from in view", () => {
    at(false);
    const { container } = render(<Proof says="Read from Sepolia’s own receipt, through Nym.">details</Proof>);
    const fold = container.querySelector("details");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary")?.textContent).toBe("Read from Sepolia’s own receipt, through Nym.");
  });

  it("opens them where there is room", () => {
    at(true);
    const { container } = render(<Proof says="Read through Nym.">details</Proof>);
    expect(container.querySelector("details")?.open).toBe(true);
  });
});
