/**
 * First line of defence for agent-written SQL. The second line is the driver:
 * Postgres runs every query inside a READ ONLY transaction and SQLite files
 * are opened read-only. Keep both. Use a read-only database role in
 * production as the third.
 */

const FORBIDDEN =
  /\b(insert|update|delete|merge|upsert|drop|alter|create|truncate|grant|revoke|copy|attach|detach|pragma|vacuum|reindex|call|execute|exec|lock|listen|notify|set|reset|into|begin|commit|rollback|savepoint)\b/i;

/** Functions with side effects or file/network access. */
const FORBIDDEN_FN =
  /\b(pg_sleep|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|lo_import|lo_export|dblink\w*|load_extension|readfile|writefile)\s*\(/i;

/** Remove string literals, quoted identifiers and comments so keyword checks see only code. */
export function stripLiterals(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/gi, "''");
}

export type GuardResult = { ok: true; sql: string } | { ok: false; reason: string };

export function guardSql(input: string): GuardResult {
  const sql = input.trim().replace(/;\s*$/, "");
  if (!sql) return { ok: false, reason: "Empty query" };
  const code = stripLiterals(sql);
  if (code.includes(";")) return { ok: false, reason: "Only one statement is allowed" };
  if (!/^\s*(select|with|values)\b/i.test(code)) {
    return { ok: false, reason: "Only SELECT queries are allowed (start with SELECT or WITH)" };
  }
  const bad = code.match(FORBIDDEN);
  if (bad) return { ok: false, reason: `Keyword not allowed in read-only queries: ${bad[1].toUpperCase()}` };
  const fn = code.match(FORBIDDEN_FN);
  if (fn) return { ok: false, reason: `Function not allowed: ${fn[1]}` };
  return { ok: true, sql };
}
