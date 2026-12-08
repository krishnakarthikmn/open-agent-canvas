/**
 * Direct (non-agent) edits: drag/resize, filter changes, manual widget edits,
 * undo, plan approval. Agent edits and user edits share ops.ts, so undo and
 * layout rules behave the same either way.
 */
import { z } from "zod";
import * as ops from "@/lib/canvas/ops";
import { normalizeLayout } from "@/lib/canvas/layout";
import { WidgetSpec, type LayoutItem } from "@/lib/canvas/schema";
import { clearMessages, deleteCanvas, getCanvas, getMessages, getToolLog, saveCanvas } from "@/lib/canvas/store";
import { runQuery } from "@/lib/data/sources";
import { body, fail, json } from "@/lib/http";
import { toTranscript } from "@/lib/transcript";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const canvas = getCanvas(id);
  if (!canvas) return fail("Not found", 404);
  return json({ canvas, transcript: toTranscript(getMessages(id), getToolLog(id)) });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  deleteCanvas(id);
  return json({ ok: true });
}

const Patch = z.object({
  layout: z.array(z.object({ i: z.string(), x: z.number(), y: z.number(), w: z.number(), h: z.number() })).optional(),
  filterValues: z.record(z.string(), z.string().nullable()).optional(),
  title: z.string().min(1).max(120).optional(),
  addWidget: WidgetSpec.optional(),
  updateWidget: z.object({ id: z.string(), patch: z.record(z.string(), z.unknown()) }).optional(),
  removeWidget: z.string().optional(),
  undo: z.literal(true).optional(),
  plan: z.enum(["approve", "dismiss"]).optional(),
  clearChat: z.literal(true).optional(),
});

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  let canvas = getCanvas(id);
  if (!canvas) return fail("Not found", 404);
  const parsed = Patch.safeParse(await body(req));
  if (!parsed.success) return fail(z.prettifyError(parsed.error));
  const p = parsed.data;
  try {
    if (p.layout) {
      // Layout moves are not undo steps: they are the person's arrangement.
      canvas = { ...canvas, layout: normalizeLayout(p.layout as LayoutItem[], new Set(canvas.widgets.map((w) => w.id))) };
    }
    if (p.filterValues) {
      const known = new Set(canvas.filters.map((f) => f.id));
      const values = Object.fromEntries(Object.entries(p.filterValues).filter(([k]) => known.has(k)));
      canvas = { ...canvas, filterValues: { ...canvas.filterValues, ...values } };
    }
    if (p.title) canvas = ops.setTitle(canvas, p.title);
    if (p.addWidget) {
      if ("query" in p.addWidget) await runQuery(p.addWidget.source, p.addWidget.query, canvas.filterValues, 5);
      canvas = ops.addWidget(canvas, p.addWidget, "user").canvas;
    }
    if (p.updateWidget) {
      const out = ops.updateWidget(canvas, p.updateWidget.id, p.updateWidget.patch);
      if ("query" in out.widget) await runQuery(out.widget.source, out.widget.query, canvas.filterValues, 5);
      canvas = out.canvas;
    }
    if (p.removeWidget) canvas = ops.removeWidget(canvas, p.removeWidget);
    if (p.undo) canvas = ops.undo(canvas);
    if (p.plan && canvas.plan) {
      canvas = p.plan === "approve" ? { ...canvas, plan: { ...canvas.plan, status: "approved" } } : { ...canvas, plan: undefined };
    }
    if (p.clearChat) clearMessages(id);
    canvas = { ...canvas, updatedAt: new Date().toISOString() };
    saveCanvas(canvas);
    return json({ canvas });
  } catch (e) {
    return fail((e as Error).message);
  }
}
