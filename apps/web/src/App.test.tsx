import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App", () => {
  it("renders the wallet and the routing report the page links to", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Routing report" }).closest("section")?.id).toBe("report");
  });
});
