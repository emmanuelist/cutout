// Static server that sends a Content-Security-Policy header.
// MODE=discover -> Report-Only policy that would block every connection (learn what Nym needs)
// MODE=enforce  -> enforced policy; CONNECT lists the only allowed connection targets.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const MODE = process.env.MODE ?? "enforce";
const CONNECT = process.env.CONNECT ?? "'self'";
const policy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src blob:",
  `connect-src ${MODE === "discover" ? "'none'" : CONNECT}`,
  "img-src 'self'",
  "style-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
const header = MODE === "discover" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";

const html = `<!doctype html><meta charset="utf-8"><title>Cutout CSP test</title><pre id="out"></pre><script type="module" src="/bundle.js"></script>`;
createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/bundle.js") {
    res.writeHead(200, { "content-type": "text/javascript", [header]: policy });
    return res.end(readFileSync(new URL("./dist/bundle.js", import.meta.url)));
  }
  if (path === "/" ) { res.writeHead(200, { "content-type": "text/html", [header]: policy }); return res.end(html); }
  res.writeHead(404); res.end();
}).listen(Number(process.env.PORT ?? 4317), () => console.log(`${MODE} on :${process.env.PORT ?? 4317}\n${header}: ${policy}`));
