import path from "node:path";
import fs from "node:fs";

/** All runtime state lives under ./data (gitignored). Override with DATA_DIR. */
export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "data"));

export function dataPath(...parts: string[]): string {
  const p = path.join(DATA_DIR, ...parts);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  return p;
}

export function dataDir(...parts: string[]): string {
  const p = path.join(DATA_DIR, ...parts);
  fs.mkdirSync(p, { recursive: true });
  return p;
}
