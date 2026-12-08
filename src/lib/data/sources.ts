/**
 * Data source registry.
 *
 * Built in:
 *  - demo     A sample B2B SaaS dataset (run `npm run seed`), so a new user
 *             gets an answer before connecting anything.
 *  - uploads  CSV files uploaded in the app become tables here.
 *  - env      DATABASE_URL, if set.
 * Plus any connections added in the app (saved to data/sources.json).
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DATA_DIR, dataPath } from "../paths";
import { Driver, PostgresDriver, QueryResult, SqliteDriver, TableInfo } from "./drivers";
import { guardSql } from "./sqlguard";
import { bindFilters } from "./template";

export const SourceConfig = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{1,40}$/),
  name: z.string().min(1).max(80),
  kind: z.enum(["postgres", "sqlite"]),
  url: z.string().min(1),
  description: z.string().max(500).optional(),
});
export type SourceConfig = z.infer<typeof SourceConfig>;

export interface SourceInfo {
  id: string;
  name: string;
  kind: "postgres" | "sqlite";
  description?: string;
  builtin: boolean;
}

const savedFile = () => dataPath("sources.json");

function readSaved(): SourceConfig[] {
  try {
    return z.array(SourceConfig).parse(JSON.parse(fs.readFileSync(savedFile(), "utf8")));
  } catch {
    return [];
  }
}

export function parseUrl(url: string): { kind: "postgres" | "sqlite"; url: string } {
  if (/^postgres(ql)?:\/\//i.test(url)) return { kind: "postgres", url };
  const file = url.replace(/^sqlite:(\/\/)?/i, "");
  return { kind: "sqlite", url: path.resolve(file) };
}

function builtins(): SourceConfig[] {
  const list: SourceConfig[] = [];
  const demo = path.join(DATA_DIR, "demo.db");
  if (fs.existsSync(demo)) {
    list.push({
      id: "demo",
      name: "Demo: B2B SaaS GTM",
      kind: "sqlite",
      url: demo,
      description:
        "Sample go-to-market data: accounts, contacts, campaigns, touches, opportunities, product usage. Fictional.",
    });
  }
  const uploads = path.join(DATA_DIR, "uploads.db");
  if (fs.existsSync(uploads)) {
    list.push({
      id: "uploads",
      name: "Uploaded files",
      kind: "sqlite",
      url: uploads,
      description: "CSV files the user uploaded, one table per file.",
    });
  }
  if (process.env.DATABASE_URL) {
    const { kind, url } = parseUrl(process.env.DATABASE_URL);
    list.push({ id: "env", name: "DATABASE_URL", kind, url, description: "Connected from the environment." });
  }
  return list;
}

function allConfigs(): SourceConfig[] {
  const seen = new Set<string>();
  return [...builtins(), ...readSaved()].filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
}

export function listSources(): SourceInfo[] {
  const builtinIds = new Set(builtins().map((s) => s.id));
  return allConfigs().map(({ id, name, kind, description }) => ({
    id,
    name,
    kind,
    description,
    builtin: builtinIds.has(id),
  }));
}

export function saveSource(cfg: SourceConfig): void {
  if (builtins().some((b) => b.id === cfg.id)) throw new Error(`"${cfg.id}" is reserved`);
  const list = readSaved().filter((s) => s.id !== cfg.id);
  fs.writeFileSync(savedFile(), JSON.stringify([...list, cfg], null, 2));
  void dropDriver(cfg.id);
}

export function removeSource(id: string): void {
  fs.writeFileSync(savedFile(), JSON.stringify(readSaved().filter((s) => s.id !== id), null, 2));
  void dropDriver(id);
}

// Drivers are cached across hot reloads in dev.
const g = globalThis as unknown as { __oacDrivers?: Map<string, Driver> };
const drivers = (g.__oacDrivers ??= new Map());

async function dropDriver(id: string) {
  const d = drivers.get(id);
  drivers.delete(id);
  await d?.close().catch(() => {});
}

export function getDriver(id: string): Driver {
  const cached = drivers.get(id);
  if (cached) return cached;
  const cfg = allConfigs().find((s) => s.id === id);
  if (!cfg) {
    const ids = allConfigs().map((s) => s.id).join(", ") || "none";
    throw new Error(`Unknown data source "${id}". Available: ${ids}`);
  }
  const d = cfg.kind === "postgres" ? new PostgresDriver(cfg.url) : new SqliteDriver(cfg.url);
  drivers.set(id, d);
  return d;
}

/** Uploads db changes when a CSV arrives; reopen so the read-only handle sees new tables. */
export function invalidateDriver(id: string) {
  void dropDriver(id);
}

export const rowLimit = () => Number(process.env.QUERY_ROW_LIMIT ?? 500);

export async function runQuery(
  sourceId: string,
  sql: string,
  filterValues: Record<string, string | null> = {},
  limit = rowLimit(),
): Promise<QueryResult> {
  const guarded = guardSql(sql);
  if (!guarded.ok) throw new Error(guarded.reason);
  const driver = getDriver(sourceId);
  const bound = bindFilters(guarded.sql, filterValues, driver.dialect);
  return driver.query(bound.sql, bound.params, limit);
}

export async function describeSource(sourceId: string): Promise<TableInfo[]> {
  return getDriver(sourceId).schema();
}

export async function testConnection(cfg: SourceConfig): Promise<number> {
  const d = cfg.kind === "postgres" ? new PostgresDriver(cfg.url) : new SqliteDriver(cfg.url);
  try {
    return (await d.schema()).length;
  } finally {
    await d.close();
  }
}
