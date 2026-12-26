#!/usr/bin/env node
// audit-path — per-cell audit of the 168 Engineering Forge cells (deliverable, criteria, coherence, exercises,
// masterability, blocking). The logic is in audit-path.ts so it reuses the app's own bank parser and seed edges;
// this launcher only runs it with vite-node (the one vitest ships) and the "@/" alias of vitest.config.ts.
//
// Usage: node scripts/forge/audit-path.mjs [--out <dir>]   (default: .forge-audit/)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const require = createRequire(path.join(root, "package.json"));
const fromVitest = createRequire(require.resolve("vitest/package.json"));
const viteNode = path.join(path.dirname(fromVitest.resolve("vite-node/package.json")), "vite-node.mjs");

const r = spawnSync(process.execPath, [viteNode, "--config", "vitest.config.ts", path.join(here, "audit-path.ts"), ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, FORGE_AUDIT_ARGS: JSON.stringify(process.argv.slice(2)) },
});
process.exit(r.status ?? 1);
