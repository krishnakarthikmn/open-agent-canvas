/**
 * MCP client manager. Connects to the MCP servers you configure and exposes
 * their tools to the agent as `mcp__<server>__<tool>`.
 *
 * Config sources:
 *  - mcp.config.json (project root): stdio and remote servers. Only this file
 *    can launch local commands, so the browser can never spawn a process.
 *  - data/mcp.remote.json: remote (Streamable HTTP) servers added in the app.
 * `${VAR}` in headers/env is replaced from process.env.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type Anthropic from "@anthropic-ai/sdk";
import { dataPath } from "../paths";

const StdioServer = z.object({
  command: z.string(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).optional(),
  disabled: z.boolean().optional(),
});
const RemoteServer = z.object({
  url: z.string().url(),
  headers: z.record(z.string(), z.string()).optional(),
  disabled: z.boolean().optional(),
});
export const ServerConfig = z.union([StdioServer, RemoteServer]);
export type ServerConfig = z.infer<typeof ServerConfig>;
const ConfigFile = z.object({ servers: z.record(z.string(), ServerConfig).default({}) });

export const SERVER_NAME = /^[a-z][a-z0-9_-]{0,30}$/;

export interface ServerStatus {
  name: string;
  transport: "stdio" | "http";
  origin: "config" | "app";
  status: "connected" | "error" | "disabled" | "connecting";
  error?: string;
  tools: { name: string; description?: string }[];
}

interface Live {
  name: string;
  client?: Client;
  status: ServerStatus;
}

const projectConfig = () => path.join(/* turbopackIgnore: true */ process.cwd(), "mcp.config.json");
const appConfig = () => dataPath("mcp.remote.json");

function readFile(file: string): Record<string, ServerConfig> {
  try {
    return ConfigFile.parse(JSON.parse(fs.readFileSync(file, "utf8"))).servers;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`[mcp] ignoring ${file}:`, (e as Error).message);
    return {};
  }
}

const interpolate = (s: string) => s.replace(/\$\{([A-Z0-9_]+)\}/gi, (_, k) => process.env[k] ?? "");
const interpolateAll = (r?: Record<string, string>) =>
  r ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, interpolate(v)])) : undefined;

interface McpState {
  live: Map<string, Live>;
  ready?: Promise<void>;
}
const g = globalThis as unknown as { __oacMcp?: McpState };
const state: McpState = (g.__oacMcp ??= { live: new Map() });

async function connect(name: string, cfg: ServerConfig, origin: ServerStatus["origin"]): Promise<Live> {
  const isStdio = "command" in cfg;
  const status: ServerStatus = {
    name,
    transport: isStdio ? "stdio" : "http",
    origin,
    status: cfg.disabled ? "disabled" : "connecting",
    tools: [],
  };
  const live: Live = { name, status };
  if (cfg.disabled) return live;
  let stderrTail = "";
  try {
    const client = new Client({ name: "open-agent-canvas", version: "0.1.0" });
    const transport = isStdio
      ? new StdioClientTransport({
          command: cfg.command,
          args: cfg.args,
          env: { ...(process.env as Record<string, string>), ...interpolateAll(cfg.env) },
          stderr: "pipe",
        })
      : new StreamableHTTPClientTransport(new URL(cfg.url), {
          requestInit: { headers: interpolateAll(cfg.headers) },
        });
    if (transport instanceof StdioClientTransport) {
      transport.stderr?.on("data", (d: Buffer) => (stderrTail = (stderrTail + d.toString()).slice(-600)));
    }
    await withTimeout(client.connect(transport), 20_000, `connect to ${name}`);
    const { tools } = await withTimeout(client.listTools(), 15_000, `list tools on ${name}`);
    live.client = client;
    status.status = "connected";
    status.tools = tools.map((t) => ({ name: t.name, description: t.description }));
    (live as Live & { rawTools?: typeof tools }).rawTools = tools;
  } catch (e) {
    status.status = "error";
    status.error = [(e as Error).message, stderrTail.trim()].filter(Boolean).join(" | stderr: ");
    console.warn(`[mcp] ${name}: ${status.error}`);
  }
  return live;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`Timed out trying to ${what}`)), ms)),
  ]);
}

export async function reloadMcp(): Promise<void> {
  for (const l of state.live.values()) await l.client?.close().catch(() => {});
  state.live.clear();
  const entries: [string, ServerConfig, ServerStatus["origin"]][] = [
    ...Object.entries(readFile(projectConfig())).map(([n, c]) => [n, c, "config"] as [string, ServerConfig, "config"]),
    ...Object.entries(readFile(appConfig())).map(([n, c]) => [n, c, "app"] as [string, ServerConfig, "app"]),
  ];
  const lives = await Promise.all(
    entries.filter(([n]) => SERVER_NAME.test(n)).map(([n, c, o]) => connect(n, c, o)),
  );
  for (const l of lives) state.live.set(l.name, l);
}

export function ensureMcp(): Promise<void> {
  return (state.ready ??= reloadMcp());
}

export async function mcpStatus(): Promise<ServerStatus[]> {
  await ensureMcp();
  return [...state.live.values()].map((l) => l.status);
}

export async function addRemoteServer(name: string, url: string, headers?: Record<string, string>) {
  if (!SERVER_NAME.test(name)) throw new Error("Name must be lowercase letters, digits, - or _");
  const current = readFile(appConfig());
  current[name] = RemoteServer.parse({ url, headers });
  fs.writeFileSync(appConfig(), JSON.stringify({ servers: current }, null, 2));
  state.ready = reloadMcp();
  await state.ready;
}

export async function removeRemoteServer(name: string) {
  const current = readFile(appConfig());
  delete current[name];
  fs.writeFileSync(appConfig(), JSON.stringify({ servers: current }, null, 2));
  state.ready = reloadMcp();
  await state.ready;
}

// ------------------------------------------------------- agent bindings ---

const toolName = (server: string, tool: string) =>
  `mcp__${server}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);

/** Tool definitions to hand to Claude, plus a resolver back to (server, tool). */
export async function mcpTools(): Promise<{
  tools: Anthropic.Tool[];
  resolve: Map<string, { server: string; tool: string }>;
}> {
  await ensureMcp();
  const tools: Anthropic.Tool[] = [];
  const resolve = new Map<string, { server: string; tool: string }>();
  for (const live of state.live.values()) {
    const raw = (live as Live & { rawTools?: { name: string; description?: string; inputSchema: unknown }[] })
      .rawTools;
    if (!live.client || !raw) continue;
    for (const t of raw) {
      const name = toolName(live.name, t.name);
      if (resolve.has(name)) continue;
      resolve.set(name, { server: live.name, tool: t.name });
      tools.push({
        name,
        description: `[MCP server: ${live.name}] ${t.description ?? t.name}`.slice(0, 1024),
        input_schema: (t.inputSchema as Anthropic.Tool.InputSchema) ?? { type: "object", properties: {} },
      });
    }
  }
  return { tools, resolve };
}

export async function callMcpTool(
  server: string,
  tool: string,
  args: Record<string, unknown>,
): Promise<{ content: Anthropic.ToolResultBlockParam["content"]; isError: boolean }> {
  const live = state.live.get(server);
  if (!live?.client) throw new Error(`MCP server ${server} is not connected`);
  const res = (await withTimeout(live.client.callTool({ name: tool, arguments: args }), 60_000, `call ${tool}`)) as {
    content?: unknown[];
    structuredContent?: unknown;
    isError?: boolean;
  };
  const blocks: Exclude<Anthropic.ToolResultBlockParam["content"], string | undefined> = [];
  for (const c of (res.content ?? []) as { type: string; text?: string; data?: string; mimeType?: string }[]) {
    if (c.type === "text" && c.text) blocks.push({ type: "text", text: c.text.slice(0, 20_000) });
    else if (c.type === "image" && c.data && c.mimeType && /^image\/(png|jpeg|gif|webp)$/.test(c.mimeType)) {
      blocks.push({
        type: "image",
        source: { type: "base64", media_type: c.mimeType as "image/png", data: c.data },
      });
    } else blocks.push({ type: "text", text: JSON.stringify(c).slice(0, 5_000) });
  }
  if (!blocks.length && res.structuredContent) {
    blocks.push({ type: "text", text: JSON.stringify(res.structuredContent).slice(0, 20_000) });
  }
  return { content: blocks.length ? blocks : "(no content)", isError: Boolean(res.isError) };
}
