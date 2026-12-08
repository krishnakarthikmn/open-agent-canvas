import { describe, expect, it } from "vitest";
import { guardSql } from "@/lib/data/sqlguard";
import { bindFilters, referencedFilters } from "@/lib/data/template";

describe("guardSql", () => {
  it.each([
    "SELECT 1",
    "select region, count(*) from accounts group by 1;",
    "WITH x AS (SELECT 1 AS a) SELECT * FROM x",
    "SELECT 'drop table x; delete' AS s",
    "SELECT replace(name, 'a', 'b'), last_update FROM t",
  ])("allows %s", (sql) => expect(guardSql(sql).ok).toBe(true));

  it.each([
    ["DELETE FROM accounts", "Only SELECT"],
    ["SELECT 1; DROP TABLE accounts", "one statement"],
    ["WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d", "DELETE"],
    ["SELECT * INTO new_t FROM accounts", "INTO"],
    ["SELECT pg_sleep(10)", "pg_sleep"],
    ["PRAGMA table_info(x)", "Only SELECT"],
    ["SELECT 1 -- ok\n; UPDATE t SET a=1", "one statement"],
  ])("blocks %s", (sql, reason) => {
    const r = guardSql(sql);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain(reason);
  });
});

describe("bindFilters", () => {
  const sql = "SELECT * FROM t WHERE ({{region}} IS NULL OR region = {{region}}) AND seg = {{ segment }}";

  it("binds positional params for postgres, reusing indexes", () => {
    const b = bindFilters(sql, { region: "EMEA", segment: null }, "postgres");
    expect(b.sql).toBe("SELECT * FROM t WHERE ($1::text IS NULL OR region = $1::text) AND seg = $2::text");
    expect(b.params).toEqual(["EMEA", null]);
  });

  it("binds named params for sqlite and treats empty as NULL", () => {
    const b = bindFilters(sql, { region: "", segment: "SMB" }, "sqlite");
    expect(b.sql).toContain("@f_region");
    expect(b.params).toEqual({ f_region: null, f_segment: "SMB" });
  });

  it("rejects unknown filters", () => {
    expect(() => bindFilters(sql, { region: null }, "sqlite")).toThrow(/segment/);
  });

  it("lists referenced filters", () => {
    expect(referencedFilters(sql)).toEqual(["region", "segment"]);
  });
});
