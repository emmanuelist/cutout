import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoReceipt } from "./NoReceipt";

afterEach(cleanup);

describe("NoReceipt", () => {
  it("says the read went unanswered and offers to read again, instead of reading forever", () => {
    const again = vi.fn();
    render(<NoReceipt open read={{ reading: false, failed: true, again }} />);
    expect(screen.getByRole("alert").textContent).toMatch(/did not answer through the tunnel/);
    expect(screen.queryByText(/Reading its receipt/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Read again" }));
    expect(again).toHaveBeenCalledOnce();
  });

  it("shows reading only while a read is under way", () => {
    render(<NoReceipt open read={{ reading: true, failed: false, again: () => undefined }} />);
    expect(screen.queryByText(/Reading its receipt from Sepolia/)).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says nothing is mined yet when the chain answered without a receipt", () => {
    render(<NoReceipt open read={{ reading: false, failed: false, again: () => undefined }} />);
    expect(screen.queryByText(/has no receipt for it yet/)).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks for the tunnel when it is closed, and offers no read", () => {
    render(<NoReceipt open={false} read={{ reading: false, failed: true, again: () => undefined }} />);
    expect(screen.queryByText(/Open the tunnel to read its receipt/)).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
