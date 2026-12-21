import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { CoverChoice } from "./CoverChoice";
import type { Cover } from "./net/tunnel";

function Harness() {
  const [cover, setCover] = useState<Cover>("light");
  return (
    <>
      <CoverChoice cover={cover} onChange={setCover} />
      <output role="status">{cover}</output>
    </>
  );
}

describe("CoverChoice", () => {
  it("starts without constant cover traffic and says what that gives up", () => {
    render(<Harness />);
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: /Constant cover traffic/ });
    expect(box.checked).toBe(false);
    expect(screen.queryByText(/could tell when you send a request, but not what or where/)).not.toBeNull();
    fireEvent.click(box);
    expect(screen.getByRole("status").textContent).toBe("full");
  });
});
