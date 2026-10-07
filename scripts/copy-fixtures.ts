// Copies the generated fixtures into the web app's public folder (the static sandbox reads them from /data/).
import { cpSync, existsSync, mkdirSync } from "node:fs";
const src = new URL("../data/fixtures/", import.meta.url), dst = new URL("../apps/web/public/data/", import.meta.url);
if (!existsSync(new URL("chronos.json", src))) throw new Error("run `make seed` (node data/simulators/generate.ts) first");
mkdirSync(dst, { recursive: true });
for (const f of ["chronos.json", "provenance.json", "boundaries"]) cpSync(new URL(f, src), new URL(f, dst), { recursive: true });
console.log("fixtures copied to apps/web/public/data");
