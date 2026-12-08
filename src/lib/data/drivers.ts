/**
 * Database drivers. Add MySQL, BigQuery, Snowflake, DuckDB... by implementing
 * `Driver` and registering the kind in sources.ts.
 */
import fs from "node:fs";
import Database from "better-sqlite3";
import pg from "pg";
import type { Dialect } from "./template";

export interface TableInfo {
  name: string;
  columns: { name: string; type: string }[];
  rowCount?: number;
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
  ms: number;
}

export interface Driver {
  dialect: Dialect;
  query(sql: string, params: unknown[] | Record<string, unknown>, limit: number): Promise<QueryResult>;
  schema(): Promise<TableInfo[]>;
  close(): Promise<void>;
}

const timeoutMs = () => Number(process.env.QUERY_TIMEOUT_MS ?? 15000);

/** Make driver values JSON-safe (bigint, Date, Buffer). */
export function toJsonSafe(v: unknown): unknown {
  if (typeof v === "bigint") {
    return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString();
  }
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v)) return `<${v.length} bytes>`;
  return v;
}

// ---------------------------------------------------------------- SQLite ---

export class SqliteDriver implements Driver {
  dialect = "sqlite" as const;
  private db: Database.Database;

  constructor(file: string) {
    if (!fs.existsSync(file)) throw new Error(`SQLite file not found: ${file}`);
    this.db = new Database(file, { readonly: true, fileMustExist: true });
    this.db.pragma(`busy_timeout = ${timeoutMs()}`);
  }

  async query(sql: string, params: unknown[] | Record<string, unknown>, limit: number): Promise<QueryResult> {
    const t0 = performance.now();
    const stmt = this.db.prepare(sql);
    if (!stmt.reader) throw new Error("Only queries that return rows are allowed");
    stmt.safeIntegers(true);
    const columns = stmt.columns().map((c) => c.name);
    const rows: Record<string, unknown>[] = [];
    let truncated = false;
    const iter = Array.isArray(params)
      ? stmt.iterate(...params)
      : Object.keys(params).length
        ? stmt.iterate(params)
        : stmt.iterate();
    for (const row of iter as Iterable<Record<string, unknown>>) {
      if (rows.length >= limit) {
        truncated = true;
        break;
      }
      rows.push(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, toJsonSafe(v)])));
      if (performance.now() - t0 > timeoutMs()) throw new Error("Query timed out");
    }
    return { columns, rows, truncated, ms: Math.round(performance.now() - t0) };
  }

  async schema(): Promise<TableInfo[]> {
    const tables = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as { name: string }[];
    return tables.slice(0, 200).map(({ name }) => {
      const cols = this.db.prepare("SELECT name, type FROM pragma_table_info(?)").all(name) as {
        name: string;
        type: string;
      }[];
      let rowCount: number | undefined;
      try {
        rowCount = Number(
          (this.db.prepare(`SELECT COUNT(*) AS n FROM "${name.replace(/"/g, '""')}"`).get() as { n: number }).n,
        );
      } catch {
        /* views can fail */
      }
      return { name, columns: cols.map((c) => ({ name: c.name, type: c.type || "ANY" })), rowCount };
    });
  }

  async close() {
    this.db.close();
  }
}

// -------------------------------------------------------------- Postgres ---

export class PostgresDriver implements Driver {
  dialect = "postgres" as const;
  private pool: pg.Pool;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 4, idleTimeoutMillis: 30_000 });
  }

  async query(sql: string, params: unknown[] | Record<string, unknown>, limit: number): Promise<QueryResult> {
    if (!Array.isArray(params)) throw new Error("Postgres expects positional params");
    const t0 = performance.now();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN READ ONLY");
      await client.query(`SET LOCAL statement_timeout = ${Math.floor(timeoutMs())}`);
      const res = await client.query({
        text: `SELECT * FROM (${sql}) AS _q LIMIT ${Math.floor(limit) + 1}`,
        values: params,
      });
      await client.query("ROLLBACK");
      const truncated = res.rows.length > limit;
      const rows = res.rows
        .slice(0, limit)
        .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, toJsonSafe(v)])));
      return {
        columns: res.fields.map((f) => f.name),
        rows,
        truncated,
        ms: Math.round(performance.now() - t0),
      };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  async schema(): Promise<TableInfo[]> {
    const res = await this.pool.query(`
      SELECT c.table_schema, c.table_name, c.column_name, c.data_type
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY c.table_schema, c.table_name, c.ordinal_position
      LIMIT 5000`);
    const byTable = new Map<string, TableInfo>();
    for (const r of res.rows) {
      const name = r.table_schema === "public" ? r.table_name : `${r.table_schema}.${r.table_name}`;
      if (!byTable.has(name)) byTable.set(name, { name, columns: [] });
      byTable.get(name)!.columns.push({ name: r.column_name, type: r.data_type });
    }
    return [...byTable.values()].slice(0, 200);
  }

  async close() {
    await this.pool.end();
  }
}
