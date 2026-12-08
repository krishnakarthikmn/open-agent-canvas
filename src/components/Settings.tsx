"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import type { SourceInfo } from "@/lib/data/sources";
import type { ServerStatus } from "@/lib/mcp/manager";

const input = "rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-indigo-400";
const button = "rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40";

export function Settings() {
  return (
    <div className="mt-6 space-y-10">
      <Sources />
      <McpServers />
    </div>
  );
}

function Sources() {
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [schema, setSchema] = useState<{ id: string; text: string } | null>(null);
  const [form, setForm] = useState({ id: "", name: "", url: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.req<{ sources: SourceInfo[] }>("/api/sources").then((r) => setSources(r.sources)), []);
  useEffect(() => void load(), [load]);

  async function add() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.req<{ tables: number }>("/api/sources", { method: "POST", body: JSON.stringify(form) });
      setMsg(`Connected. Found ${r.tables} tables.`);
      setForm({ id: "", name: "", url: "" });
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function showSchema(id: string) {
    try {
      const r = await api.req<{ tables: { name: string; columns: { name: string; type: string }[]; rowCount?: number }[] }>(
        `/api/sources?schema=${encodeURIComponent(id)}`,
      );
      setSchema({
        id,
        text: r.tables.map((t) => `${t.name}${t.rowCount !== undefined ? ` (${t.rowCount})` : ""}: ${t.columns.map((c) => c.name).join(", ")}`).join("\n"),
      });
    } catch (e) {
      setSchema({ id, text: (e as Error).message });
    }
  }

  return (
    <section>
      <h2 className="text-lg font-semibold">Data sources</h2>
      <p className="text-sm text-slate-500">
        Queries are read-only: one SELECT at a time, Postgres runs inside a READ ONLY transaction, SQLite opens read-only. Use a read-only database user anyway.
      </p>
      <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {sources.map((s) => (
          <div key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <div className="font-medium">
                {s.name} <span className="font-mono text-xs text-slate-400">{s.id}</span>
              </div>
              <div className="truncate text-xs text-slate-500">{s.description ?? s.kind}</div>
            </div>
            <button onClick={() => showSchema(s.id)} className="text-xs text-indigo-600 hover:underline">
              schema
            </button>
            {!s.builtin && (
              <button
                onClick={() => api.req(`/api/sources?id=${s.id}`, { method: "DELETE" }).then(load)}
                className="text-xs text-rose-600 hover:underline"
              >
                remove
              </button>
            )}
          </div>
        ))}
        {!sources.length && <div className="px-4 py-3 text-sm text-slate-400">No sources yet. Run `npm run seed` for demo data.</div>}
      </div>
      {schema && <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{schema.text}</pre>}

      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-sm font-medium">Connect a database</div>
        <div className="mt-2 grid gap-2 sm:grid-cols-[120px_1fr]">
          <input className={input} placeholder="id (e.g. warehouse)" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} />
          <input className={input} placeholder="Display name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <input
          className={`${input} mt-2 w-full font-mono`}
          placeholder="postgres://readonly:pass@host:5432/db  or  sqlite:./path/to/file.db"
          value={form.url}
          onChange={(e) => setForm({ ...form, url: e.target.value })}
        />
        <div className="mt-2 flex items-center gap-3">
          <button className={button} disabled={busy || !form.id || !form.name || !form.url} onClick={add}>
            {busy ? "Testing…" : "Test and save"}
          </button>
          {msg && <span className="text-xs text-slate-600">{msg}</span>}
        </div>
        <p className="mt-2 text-xs text-slate-400">Saved to data/sources.json on this machine (gitignored). Prefer DATABASE_URL in .env.local for secrets.</p>
      </div>
    </section>
  );
}

function McpServers() {
  const [servers, setServers] = useState<ServerStatus[] | null>(null);
  const [form, setForm] = useState({ name: "", url: "", token: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.req<{ servers: ServerStatus[] }>("/api/mcp").then((r) => setServers(r.servers)), []);
  useEffect(() => void load(), [load]);

  async function run(p: Promise<{ servers: ServerStatus[] }>) {
    setBusy(true);
    setMsg(null);
    try {
      setServers((await p).servers);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2 className="text-lg font-semibold">MCP servers</h2>
      <p className="text-sm text-slate-500">
        Tools from connected servers are available to the agent as <code>mcp__server__tool</code>. Local (stdio) servers go in{" "}
        <code>mcp.config.json</code>; remote servers can be added here.
      </p>
      <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {servers === null && <div className="px-4 py-3 text-sm text-slate-400">Connecting…</div>}
        {servers?.length === 0 && <div className="px-4 py-3 text-sm text-slate-400">No MCP servers configured.</div>}
        {servers?.map((s) => (
          <div key={s.name} className="px-4 py-2.5 text-sm">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${s.status === "connected" ? "bg-emerald-500" : s.status === "disabled" ? "bg-slate-300" : "bg-rose-500"}`}
              />
              <span className="font-medium">{s.name}</span>
              <span className="text-xs text-slate-400">
                {s.transport} · {s.origin === "config" ? "mcp.config.json" : "added in app"}
              </span>
              {s.origin === "app" && (
                <button
                  onClick={() => run(api.req(`/api/mcp?name=${s.name}`, { method: "DELETE" }))}
                  className="ml-auto text-xs text-rose-600 hover:underline"
                >
                  remove
                </button>
              )}
            </div>
            {s.error && <div className="mt-1 text-xs text-rose-600">{s.error}</div>}
            {s.tools.length > 0 && <div className="mt-1 text-xs text-slate-500">{s.tools.map((t) => t.name).join(", ")}</div>}
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-sm font-medium">Add a remote MCP server</div>
        <div className="mt-2 grid gap-2 sm:grid-cols-[140px_1fr]">
          <input className={input} placeholder="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={input} placeholder="https://example.com/mcp" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
        </div>
        <input
          className={`${input} mt-2 w-full`}
          placeholder="Bearer token (optional)"
          type="password"
          value={form.token}
          onChange={(e) => setForm({ ...form, token: e.target.value })}
        />
        <div className="mt-2 flex items-center gap-3">
          <button
            className={button}
            disabled={busy || !form.name || !form.url}
            onClick={() =>
              run(
                api.req("/api/mcp", {
                  method: "POST",
                  body: JSON.stringify({
                    name: form.name,
                    url: form.url,
                    headers: form.token ? { Authorization: `Bearer ${form.token}` } : undefined,
                  }),
                }),
              ).then(() => setForm({ name: "", url: "", token: "" }))
            }
          >
            Connect
          </button>
          <button onClick={() => run(api.req("/api/mcp", { method: "PUT" }))} className="text-sm text-slate-600 hover:underline">
            Reload all
          </button>
          {msg && <span className="text-xs text-rose-600">{msg}</span>}
        </div>
      </div>
    </section>
  );
}
