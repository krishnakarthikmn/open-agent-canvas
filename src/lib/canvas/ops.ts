/**
 * Pure canvas operations. Every agent or user edit goes through here, so the
 * rules (layout ownership, undo snapshots, scoped edits) live in one place and
 * are unit-tested without a model.
 */
import { randomUUID } from "node:crypto";
import { placeNew, removeItem, resizeItem } from "./layout";
import {
  Canvas,
  CanvasContent,
  FilterSpec,
  Widget,
  WidgetSpec,
} from "./schema";

const MAX_HISTORY = 50;

export class CanvasOpError extends Error {}

export function snapshot(canvas: Canvas, label: string): Canvas {
  const content: CanvasContent = structuredClone({
    title: canvas.title,
    widgets: canvas.widgets,
    layout: canvas.layout,
    filters: canvas.filters,
  });
  const history = [...canvas.history, { at: new Date().toISOString(), label, content }];
  return { ...canvas, history: history.slice(-MAX_HISTORY) };
}

export function undo(canvas: Canvas): Canvas {
  const last = canvas.history.at(-1);
  if (!last) throw new CanvasOpError("Nothing to undo");
  return {
    ...canvas,
    ...structuredClone(last.content),
    history: canvas.history.slice(0, -1),
    updatedAt: new Date().toISOString(),
  };
}

export function addWidget(
  canvas: Canvas,
  spec: WidgetSpec,
  createdBy: Widget["createdBy"],
): { canvas: Canvas; widget: Widget } {
  const id = `w_${randomUUID().slice(0, 8)}`;
  const widget = { ...spec, id, version: 1, createdBy } as Widget;
  const next = snapshot(canvas, `Add “${spec.title}”`);
  return {
    widget,
    canvas: {
      ...next,
      widgets: [...next.widgets, widget],
      layout: placeNew(next.layout, id, spec.size ?? "m"),
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Patch a widget. `type` may change (e.g. bar chart -> table) but the result
 * must validate as a complete spec. Position is preserved.
 */
export function updateWidget(
  canvas: Canvas,
  id: string,
  patch: Record<string, unknown>,
): { canvas: Canvas; widget: Widget } {
  const current = canvas.widgets.find((w) => w.id === id);
  if (!current) throw new CanvasOpError(`No widget with id ${id}`);
  const { id: _i, version: _v, createdBy: _c, ...rest } = current;
  const merged = WidgetSpec.safeParse({ ...rest, ...patch });
  if (!merged.success) {
    throw new CanvasOpError(`Invalid widget after patch: ${merged.error.message}`);
  }
  const widget = {
    ...merged.data,
    id,
    version: current.version + 1,
    createdBy: current.createdBy,
  } as Widget;
  const next = snapshot(canvas, `Edit “${current.title}”`);
  const layout =
    merged.data.size !== current.size
      ? resizeItem(next.layout, id, merged.data.size)
      : next.layout;
  return {
    widget,
    canvas: {
      ...next,
      widgets: next.widgets.map((w) => (w.id === id ? widget : w)),
      layout,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function removeWidget(canvas: Canvas, id: string): Canvas {
  const current = canvas.widgets.find((w) => w.id === id);
  if (!current) throw new CanvasOpError(`No widget with id ${id}`);
  const next = snapshot(canvas, `Remove “${current.title}”`);
  return {
    ...next,
    widgets: next.widgets.filter((w) => w.id !== id),
    layout: removeItem(next.layout, id),
    updatedAt: new Date().toISOString(),
  };
}

export function setFilters(canvas: Canvas, filters: FilterSpec[]): Canvas {
  const ids = new Set<string>();
  for (const f of filters) {
    if (ids.has(f.id)) throw new CanvasOpError(`Duplicate filter id ${f.id}`);
    ids.add(f.id);
  }
  const next = snapshot(canvas, "Update filters");
  const filterValues: Record<string, string | null> = {};
  for (const f of filters) {
    filterValues[f.id] = canvas.filterValues[f.id] ?? f.defaultValue ?? null;
  }
  return { ...next, filters, filterValues, updatedAt: new Date().toISOString() };
}

export function setTitle(canvas: Canvas, title: string): Canvas {
  const next = snapshot(canvas, "Rename canvas");
  return { ...next, title: title.slice(0, 120), updatedAt: new Date().toISOString() };
}

/** A compact, model-friendly description of the canvas, for the agent's context. */
export function describeCanvas(canvas: Canvas): string {
  const widgets = canvas.widgets.map((w) => {
    const base = { id: w.id, type: w.type, title: w.title, size: w.size };
    if (w.type === "chart")
      return { ...base, source: w.source, chartType: w.chartType, x: w.x, y: w.y, query: w.query };
    if (w.type === "kpi" || w.type === "table") return { ...base, source: w.source, query: w.query };
    if (w.type === "text") return { ...base, markdown: w.markdown.slice(0, 300) };
    return { ...base, url: w.url };
  });
  return JSON.stringify(
    {
      title: canvas.title,
      widgets,
      filters: canvas.filters.map((f) => ({ id: f.id, label: f.label, kind: f.kind })),
      filterValues: canvas.filterValues,
    },
    null,
    1,
  );
}
