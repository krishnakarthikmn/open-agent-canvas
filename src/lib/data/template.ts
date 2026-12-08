/**
 * Canvas filters are referenced in widget SQL as {{filter_id}} and bound as
 * real parameters, never string-interpolated. Unset filters bind NULL, so the
 * idiom `({{region}} IS NULL OR region = {{region}})` means "All".
 *
 * Values are always text. Cast in SQL when comparing to other types,
 * e.g. `created_at >= CAST({{start_date}} AS DATE)`.
 */
export type Dialect = "postgres" | "sqlite";

export interface Bound {
  sql: string;
  /** Positional params for postgres, named object for sqlite. */
  params: unknown[] | Record<string, unknown>;
  used: string[];
}

const TOKEN = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/gi;

export function bindFilters(
  sql: string,
  values: Record<string, string | null | undefined>,
  dialect: Dialect,
): Bound {
  const used: string[] = [];
  const unknown: string[] = [];
  const index = new Map<string, number>();

  const out = sql.replace(TOKEN, (_m, raw: string) => {
    const id = raw.toLowerCase();
    if (!(id in values)) unknown.push(id);
    if (!index.has(id)) {
      used.push(id);
      index.set(id, used.length);
    }
    return dialect === "postgres" ? `$${index.get(id)}::text` : `@f_${id}`;
  });

  if (unknown.length) {
    throw new Error(
      `Query references unknown filter(s): ${[...new Set(unknown)].join(", ")}. Define them with set_filters first.`,
    );
  }
  const val = (id: string) => {
    const v = values[id];
    return v === undefined || v === "" ? null : v;
  };
  const params =
    dialect === "postgres"
      ? used.map(val)
      : Object.fromEntries(used.map((id) => [`f_${id}`, val(id)]));
  return { sql: out, params, used };
}

export function referencedFilters(sql: string): string[] {
  return [...new Set([...sql.matchAll(TOKEN)].map((m) => m[1].toLowerCase()))];
}
