import { createHash } from "node:crypto";
import { mkdir, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
// PP_SDK: path to privacy-pools-v2-monorepo/packages at sdk-1.2.0, with core-sdk built.
const repo = `${process.env.PP_SDK ?? (console.error("set PP_SDK"), process.exit(64))}/core-sdk/dist/index.js`;
const { DEFAULT_CIRCUIT_MANIFEST: M } = await import(repo);
const out = process.argv[2];
const names = ["deposit", "ragequit", "transact_1x1", "transact_1x2", "transact_2x1", "transact_2x2"];
const gws = ["https://ipfs.io/ipfs", "https://dweb.link/ipfs", "https://gateway.pinata.cloud/ipfs"];
async function get(cid, sha) {
  for (const g of gws) {
    try {
      const r = await fetch(`${g}/${cid}`, { signal: AbortSignal.timeout(300_000) });
      if (!r.ok) throw new Error(r.status);
      const b = new Uint8Array(await r.arrayBuffer());
      const h = createHash("sha256").update(b).digest("hex");
      if (h !== sha) throw new Error(`sha mismatch ${h}`);
      return b;
    } catch (e) { console.log(`  ${g} ${cid}: ${e.message}`); }
  }
  throw new Error(`all gateways failed for ${cid}`);
}
for (const n of names) {
  const m = M[n]; const dir = join(out, n);
  await mkdir(join(dir, `${n}_js`), { recursive: true });
  const files = [[m.wasm, m.wasmSha256, join(dir, `${n}_js`, `${n}.wasm`)], [m.provingKey, m.provingKeySha256, join(dir, "groth16_pkey.zkey")], [m.verificationKey, m.verificationKeySha256, join(dir, "groth16_vkey.json")]];
  for (const [cid, sha, p] of files) {
    try { await stat(p); continue; } catch {}
    const t = Date.now(); const b = await get(cid, sha); await writeFile(p, b);
    console.log(`${n} ${p.split("/").pop()} ${(b.length/1e6).toFixed(1)} MB ${((Date.now()-t)/1000).toFixed(1)}s sha ok`);
  }
}
console.log("done");
