import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { BUILD_COMMIT } from "./build";

describe("App", () => {
  it("shows the commit the bundle was built from", () => {
    render(<App />);
    expect(BUILD_COMMIT).toMatch(/^([0-9a-f]{7}|unknown)$/);
    expect(screen.getByText(BUILD_COMMIT)).toBeTruthy();
  });
});
