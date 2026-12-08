/** POST a message; the agent's events stream back as Server-Sent Events. */
import { z } from "zod";
import type { AgentEvent } from "@/lib/agent/events";
import { runAgent } from "@/lib/agent/loop";
import { getCanvas } from "@/lib/canvas/store";
import { body, fail } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Input = z.object({
  canvasId: z.string(),
  text: z.string().min(1).max(20_000),
  mode: z.enum(["plan", "build"]).default("build"),
  focusWidgetId: z.string().optional(),
  images: z.array(z.string()).max(5).optional(),
});

const g = globalThis as unknown as { __oacRunning?: Set<string> };
const running = (g.__oacRunning ??= new Set());

export async function POST(req: Request) {
  const parsed = Input.safeParse(await body(req));
  if (!parsed.success) return fail(z.prettifyError(parsed.error));
  const input = parsed.data;
  if (!getCanvas(input.canvasId)) return fail("Canvas not found", 404);
  if (running.has(input.canvasId)) return fail("The agent is already working on this canvas", 409);
  running.add(input.canvasId);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: AgentEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          /* client went away */
        }
      };
      emit({ type: "RUN_STARTED", runId: crypto.randomUUID() });
      try {
        await runAgent({ ...input, signal: req.signal, emit });
      } finally {
        running.delete(input.canvasId);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
