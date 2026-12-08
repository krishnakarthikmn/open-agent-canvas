import { z } from "zod";
import { describeSource, listSources, parseUrl, removeSource, saveSource, testConnection } from "@/lib/data/sources";
import { body, fail, json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("schema");
  if (id) {
    try {
      return json({ tables: await describeSource(id) });
    } catch (e) {
      return fail((e as Error).message, 422);
    }
  }
  return json({ sources: listSources() });
}

const Add = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{1,40}$/, "id: lowercase letters, digits, - or _"),
  name: z.string().min(1).max(80),
  url: z.string().min(3),
  description: z.string().max(500).optional(),
});

export async function POST(req: Request) {
  const parsed = Add.safeParse(await body(req));
  if (!parsed.success) return fail(z.prettifyError(parsed.error));
  const { kind, url } = parseUrl(parsed.data.url);
  const cfg = { ...parsed.data, kind, url };
  try {
    const tables = await testConnection(cfg);
    saveSource(cfg);
    return json({ ok: true, tables }, 201);
  } catch (e) {
    return fail(`Could not connect: ${(e as Error).message}`, 422);
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return fail("id required");
  removeSource(id);
  return json({ ok: true });
}
