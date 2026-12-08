/**
 * Uploads: images become canvas widgets (and can be shown to the model);
 * CSV files become queryable tables in the "uploads" SQLite source.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import Papa from "papaparse";
import { dataDir, dataPath } from "./paths";
import { invalidateDriver } from "./data/sources";

export const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CSV_BYTES = 50 * 1024 * 1024;

export interface SavedImage {
  name: string;
  url: string;
  mediaType: string;
  bytes: number;
}

export function saveImage(buf: Buffer, mediaType: string): SavedImage {
  const ext = IMAGE_TYPES[mediaType];
  if (!ext) throw new Error(`Unsupported image type ${mediaType}. Use PNG, JPEG, GIF or WebP.`);
  if (buf.length > MAX_IMAGE_BYTES) throw new Error("Image is larger than 5 MB");
  const name = `${randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(/* turbopackIgnore: true */ dataDir("uploads"), name), buf);
  return { name, url: `/api/uploads/${name}`, mediaType, bytes: buf.length };
}

export function readUpload(name: string): { buf: Buffer; mediaType: string } | null {
  if (!/^[a-f0-9-]{36}\.(png|jpg|gif|webp)$/.test(name)) return null;
  const file = path.join(/* turbopackIgnore: true */ dataDir("uploads"), name);
  if (!fs.existsSync(file)) return null;
  const ext = name.split(".").pop()!;
  const mediaType = Object.entries(IMAGE_TYPES).find(([, e]) => e === ext)![0];
  return { buf: fs.readFileSync(file), mediaType };
}

/** Turn "Q3 Pipeline (final).csv" into "q3_pipeline_final". */
export function tableNameFor(filename: string): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  return /^[a-z]/.test(base) ? base : `t_${base || "upload"}`;
}

function inferType(values: string[]): "INTEGER" | "REAL" | "TEXT" {
  const sample = values.filter((v) => v !== "").slice(0, 500);
  if (!sample.length) return "TEXT";
  if (sample.every((v) => /^-?\d+$/.test(v) && Math.abs(Number(v)) < Number.MAX_SAFE_INTEGER)) return "INTEGER";
  if (sample.every((v) => /^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(v))) return "REAL";
  return "TEXT";
}

export function importCsv(filename: string, text: string): { table: string; rows: number; columns: string[] } {
  if (Buffer.byteLength(text) > MAX_CSV_BYTES) throw new Error("CSV is larger than 50 MB");
  const parsed = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  if (parsed.errors.length && !parsed.data.length) throw new Error(parsed.errors[0].message);
  const [header, ...rows] = parsed.data;
  if (!header?.length || !rows.length) throw new Error("CSV needs a header row and at least one data row");

  const used = new Set<string>();
  const columns = header.map((h, i) => {
    let c = tableNameFor(h || `col_${i + 1}`);
    while (used.has(c)) c = `${c}_${i + 1}`;
    used.add(c);
    return c;
  });
  const types = columns.map((_, i) => inferType(rows.map((r) => (r[i] ?? "").trim())));
  const table = tableNameFor(filename);

  const db = new Database(dataPath("uploads.db"));
  try {
    db.exec(`DROP TABLE IF EXISTS "${table}"`);
    db.exec(`CREATE TABLE "${table}" (${columns.map((c, i) => `"${c}" ${types[i]}`).join(", ")})`);
    const insert = db.prepare(`INSERT INTO "${table}" VALUES (${columns.map(() => "?").join(", ")})`);
    db.transaction(() => {
      for (const r of rows) {
        insert.run(
          columns.map((_, i) => {
            const v = (r[i] ?? "").trim();
            if (v === "") return null;
            return types[i] === "TEXT" ? v : Number(v);
          }),
        );
      }
    })();
  } finally {
    db.close();
  }
  invalidateDriver("uploads");
  return { table, rows: rows.length, columns };
}
