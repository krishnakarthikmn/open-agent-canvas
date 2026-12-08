/** Run a widget's query (or a filter's options query) with the canvas filter values. */
import { isDataWidget } from "@/lib/canvas/schema";
import { getCanvas } from "@/lib/canvas/store";
import { runQuery } from "@/lib/data/sources";
import { body, fail, json } from "@/lib/http";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const canvas = getCanvas(id);
  if (!canvas) return fail("Not found", 404);
  const { widgetId, filterId } = await body<{ widgetId?: string; filterId?: string }>(req);
  try {
    if (filterId) {
      const f = canvas.filters.find((x) => x.id === filterId);
      if (!f) return fail("Unknown filter", 404);
      if (!f.optionsQuery || !f.source) return json({ options: f.options ?? [] });
      const r = await runQuery(f.source, f.optionsQuery, {}, 500);
      const col = r.columns[0];
      return json({ options: r.rows.map((row) => String(row[col] ?? "")).filter(Boolean) });
    }
    const w = canvas.widgets.find((x) => x.id === widgetId);
    if (!w || !isDataWidget(w)) return fail("Unknown data widget", 404);
    return json(await runQuery(w.source, w.query, canvas.filterValues));
  } catch (e) {
    return fail((e as Error).message, 422);
  }
}
