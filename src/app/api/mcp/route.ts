import { z } from "zod";
import { addRemoteServer, mcpStatus, reloadMcp, removeRemoteServer } from "@/lib/mcp/manager";
import { body, fail, json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  return json({ servers: await mcpStatus() });
}

const Add = z.object({
  name: z.string(),
  url: z.string().url(),
  headers: z.record(z.string(), z.string()).optional(),
});

/** Add a remote (Streamable HTTP) server. Local stdio servers go in mcp.config.json. */
export async function POST(req: Request) {
  const parsed = Add.safeParse(await body(req));
  if (!parsed.success) return fail(z.prettifyError(parsed.error));
  try {
    await addRemoteServer(parsed.data.name, parsed.data.url, parsed.data.headers);
    return json({ servers: await mcpStatus() }, 201);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function PUT() {
  await reloadMcp();
  return json({ servers: await mcpStatus() });
}

export async function DELETE(req: Request) {
  const name = new URL(req.url).searchParams.get("name");
  if (!name) return fail("name required");
  await removeRemoteServer(name);
  return json({ servers: await mcpStatus() });
}
