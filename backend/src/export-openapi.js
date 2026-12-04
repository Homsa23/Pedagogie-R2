import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const source = path.join(ROOT, "..", "docs", "openapi.yaml");
const targetDir = path.join(ROOT, "..", "..", "docs");
fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(source, path.join(targetDir, "openapi.yaml"));
console.log(`[openapi] Spécification exportée vers ${path.join(targetDir, "openapi.yaml")}`);
