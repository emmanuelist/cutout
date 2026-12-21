import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CSP, MEASURE_CSP, MEASURE_ORIGINS, MEASURE_PATH, cspFor } from "./csp";
import { DIRECT_ORIGINS } from "./measure/flows";

type Rule = { source: string; headers: { key: string; value: string }[] };
type VercelConfig = { headers: Rule[] };

const config = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../vercel.json"), "utf8"),
) as VercelConfig;

const policy = (rule: Rule | undefined) =>
  rule?.headers.find((header) => header.key === "Content-Security-Policy")?.value;

// Vercel matches a source as a regular expression over the whole path.
const matches = (rule: Rule, path: string) => new RegExp(`^${rule.source}$`).test(path);

/** Every policy Vercel would send for a path: each matching rule's. */
const sent = (path: string) =>
  config.headers.filter((rule) => matches(rule, path)).map(policy).filter(Boolean);

// Production headers come from vercel.json; they must be exactly the policies in csp.ts.
describe("production CSP", () => {
  it("sends the wallet's policy, and only it, on every path but the routing check", () => {
    for (const path of ["/", "/index.html", "/assets/app.js", "/circuits/deposit/x.wasm", "/measure", "/measure.html.bak"]) {
      expect(sent(path), path).toEqual([CSP]);
    }
  });

  it("sends the routing check its own policy, and only it", () => {
    expect(sent(MEASURE_PATH)).toEqual([MEASURE_CSP]);
  });

  it("never sends a report-only policy", () => {
    const keys = config.headers.flatMap((rule) => rule.headers.map((header) => header.key));
    expect(keys.some((key) => key.endsWith("-Report-Only"))).toBe(false);
  });

  it("serves the same per-path policy in preview as in production", () => {
    expect(cspFor("/")).toBe(CSP);
    expect(cspFor("/measure")).toBe(CSP);
    expect(cspFor(MEASURE_PATH)).toBe(MEASURE_CSP);
    expect(cspFor(`${MEASURE_PATH}?x=1`)).toBe(MEASURE_CSP);
  });
});

describe("the routing check's exception", () => {
  it("allows direct connections to exactly the hosts the page measures", () => {
    expect([...new Set(DIRECT_ORIGINS)].sort()).toEqual([...MEASURE_ORIGINS].sort());
  });

  it("the wallet's policy allows none of them", () => {
    for (const origin of MEASURE_ORIGINS) expect(CSP).not.toContain(origin);
  });

  it("only widens connect-src", () => {
    const directives = (value: string) => new Map(value.split("; ").map((d) => [d.split(" ")[0], d]));
    const wallet = directives(CSP);
    const measure = directives(MEASURE_CSP);
    expect([...measure.keys()]).toEqual([...wallet.keys()]);
    for (const [name, value] of wallet) if (name !== "connect-src") expect(measure.get(name)).toBe(value);
  });
});
