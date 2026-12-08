import { createCanvas, listCanvases } from "@/lib/canvas/store";
import { body, json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  return json({ canvases: listCanvases() });
}

export async function POST(req: Request) {
  const { title } = await body<{ title?: string }>(req);
  return json({ canvas: createCanvas(title?.trim() || "Untitled canvas") }, 201);
}
