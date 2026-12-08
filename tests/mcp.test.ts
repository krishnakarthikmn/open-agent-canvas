import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

describe("MCP manager", () => {
  const cwd = process.cwd();
  const tmp = fs.mkdtempSync(path.join(process.env.DATA_DIR!, "mcp-"));

  afterAll(() => process.chdir(cwd));

  it("connects to a stdio server from mcp.config.json and calls its tool", async () => {
    fs.writeFileSync(
      path.join(tmp, "mcp.config.json"),
      JSON.stringify({
        servers: {
          echo: { command: process.execPath, args: [path.join(cwd, "node_modules/tsx/dist/cli.mjs"), path.join(cwd, "tests/fixtures/echo-mcp-server.mts")] },
          off: { url: "https://example.invalid/mcp", disabled: true },
        },
      }),
    );
    process.chdir(tmp);
    const { mcpStatus, mcpTools, callMcpTool } = await import("@/lib/mcp/manager");
    const status = await mcpStatus();
    expect(status.find((s) => s.name === "echo")).toMatchObject({ status: "connected", tools: [{ name: "shout" }] });
    expect(status.find((s) => s.name === "off")?.status).toBe("disabled");

    const { tools, resolve } = await mcpTools();
    expect(tools.map((t) => t.name)).toEqual(["mcp__echo__shout"]);
    expect(resolve.get("mcp__echo__shout")).toEqual({ server: "echo", tool: "shout" });

    const out = await callMcpTool("echo", "shout", { text: "pipeline" });
    expect(out).toEqual({ content: [{ type: "text", text: "PIPELINE" }], isError: false });
  }, 30_000);
});
