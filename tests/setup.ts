import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Each test run gets its own data dir with a fresh demo database.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oac-test-"));
process.env.DATA_DIR = dir;
execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "scripts/seed-demo.ts"], {
  env: { ...process.env, DATA_DIR: dir },
  stdio: "ignore",
});
