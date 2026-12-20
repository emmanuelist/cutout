import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CSP } from "./csp";

type VercelConfig = {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};

// Production headers come from vercel.json; they must be exactly the policy in csp.ts.
describe("production CSP", () => {
  it("vercel.json sends the policy from csp.ts on every route", () => {
    const config = JSON.parse(
      readFileSync(resolve(process.cwd(), "../../vercel.json"), "utf8"),
    ) as VercelConfig;
    const all = config.headers.find((rule) => rule.source === "/(.*)");
    const csp = all?.headers.find((header) => header.key === "Content-Security-Policy");
    expect(csp?.value).toBe(CSP);
    expect(all?.headers.some((header) => header.key.endsWith("-Report-Only"))).toBe(false);
  });
});
