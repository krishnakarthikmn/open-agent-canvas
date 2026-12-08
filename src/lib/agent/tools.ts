/**
 * Agent tools. Two families:
 *  - Data tools: read-only exploration of connected sources.
 *  - Canvas tools: the agent's only way to change the canvas. Each one goes
 *    through ops.ts (undo snapshot, layout rules) and emits STATE_SNAPSHOT so
 *    the browser re-renders widget by widget as the agent works.
 */
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import * as ops from "../canvas/ops";
import { FilterSpec, Widget, WidgetSpec, isDataWidget } from "../canvas/schema";
import { getCanvas, saveCanvas } from "../canvas/store";
import { describeSource, listSources, runQuery } from "../data/sources";
import { referencedFilters } from "../data/template";
import type { Emit } from "./events";

export interface ToolContext {
  canvasId: string;
  mode: "plan" | "build";
  focusWidgetId?: string;
  emit: Emit;
}

export interface ToolOutcome {
  content: Anthropic.ToolResultBlockParam["content"];
  isError?: boolean;
  /** Short line for the chat timeline. */
  summary: string;
  /** End the agent turn after this tool (used by propose_plan). */
  endTurn?: boolean;
}

interface ToolDef<S extends z.ZodType> {
  description: string;
  input: S;
  run: (input: z.infer<S>, ctx: ToolContext) => Promise<ToolOutcome>;
}

const def = <S extends z.ZodType>(d: ToolDef<S>) => d;

class ToolError extends Error {}

// ----------------------------------------------------------------- helpers ---

function formatRows(columns: string[], rows: Record<string, unknown>[], max = 30): string {
  const head = columns.join(" | ");
  const body = rows
    .slice(0, max)
    .map((r) => columns.map((c) => JSON.stringify(r[c] ?? null)).join(" | "))
    .join("\n");
  const more = rows.length > max ? `\n… ${rows.length - max} more rows` : "";
  return `${head}\n${body}${more}`;
}

function loadCanvas(ctx: ToolContext) {
  const canvas = getCanvas(ctx.canvasId);
  if (!canvas) throw new ToolError("Canvas no longer exists");
  return canvas;
}

function commit(ctx: ToolContext, canvas: ReturnType<typeof loadCanvas>) {
  saveCanvas(canvas);
  ctx.emit({ type: "STATE_SNAPSHOT", snapshot: canvas });
}

function guardMode(ctx: ToolContext) {
  if (ctx.mode === "plan") {
    throw new ToolError(
      "Plan mode is on: the canvas cannot change yet. Call propose_plan with the widgets you intend to build, then stop.",
    );
  }
}

function guardFocus(ctx: ToolContext, id: string) {
  if (ctx.focusWidgetId && ctx.focusWidgetId !== id) {
    throw new ToolError(
      `The person is editing widget ${ctx.focusWidgetId} only. Do not change ${id}. Ask them first if another widget must change.`,
    );
  }
}

/** Run a data widget's query and check that the fields it plots exist. */
async function validateWidget(widget: WidgetSpec, filterValues: Record<string, string | null>) {
  if (!("query" in widget)) return null;
  const result = await runQuery(widget.source, widget.query, filterValues, 200);
  const cols = new Set(result.columns);
  const need =
    widget.type === "kpi"
      ? [widget.valueField, ...(widget.compareField ? [widget.compareField] : [])]
      : widget.type === "chart"
        ? [widget.x, ...widget.y]
        : (widget.columns ?? []);
  const missing = need.filter((c) => !cols.has(c));
  if (missing.length) {
    throw new ToolError(
      `The query ran but does not return column(s) ${missing.join(", ")}. It returns: ${result.columns.join(", ")}. Fix the query or the field names.`,
    );
  }
  if (widget.type === "kpi" && result.rows.length === 0) {
    throw new ToolError("The KPI query returned no rows. A KPI needs exactly one row.");
  }
  return result;
}

// ------------------------------------------------------------------- tools ---

export const TOOLS = {
  list_sources: def({
    description: "List the data sources the person has connected, with a short description of each.",
    input: z.object({}),
    async run() {
      const sources = listSources();
      if (!sources.length) {
        return {
          content:
            "No data sources are connected. Tell the person to run `npm run seed` for the demo data, upload a CSV, or add a database in Settings.",
          summary: "No sources connected",
        };
      }
      return { content: JSON.stringify(sources, null, 1), summary: `${sources.length} source(s)` };
    },
  }),

  describe_source: def({
    description: "Get tables, columns, types and row counts for one data source.",
    input: z.object({ source: z.string() }),
    async run({ source }) {
      const tables = await describeSource(source);
      const text = tables
        .map(
          (t) =>
            `${t.name}${t.rowCount !== undefined ? ` (${t.rowCount} rows)` : ""}: ${t.columns
              .map((c) => `${c.name} ${c.type}`)
              .join(", ")}`,
        )
        .join("\n");
      return { content: text || "(no tables)", summary: `${tables.length} tables in ${source}` };
    },
  }),

  run_sql: def({
    description:
      "Run one read-only SELECT against a source to explore data or answer a question. Returns up to 50 rows. Use canvas filters only inside widget queries, not here.",
    input: z.object({
      source: z.string(),
      sql: z.string(),
      purpose: z.string().optional().describe("One line on what you are checking"),
    }),
    async run({ source, sql }) {
      const r = await runQuery(source, sql, {}, 50);
      return {
        content: `${r.rows.length} row(s)${r.truncated ? " (truncated)" : ""} in ${r.ms} ms\n${formatRows(r.columns, r.rows)}`,
        summary: `Query returned ${r.rows.length}${r.truncated ? "+" : ""} rows`,
      };
    },
  }),

  add_widget: def({
    description:
      "Add one widget to the canvas. The query is executed first; on failure nothing is added and you get the error. Returns the new widget id and a sample of the data.",
    input: z.object({ widget: WidgetSpec }),
    async run({ widget }, ctx) {
      guardMode(ctx);
      let canvas = loadCanvas(ctx);
      const unknown = "query" in widget ? referencedFilters(widget.query).filter((f) => !canvas.filters.some((x) => x.id === f)) : [];
      if (unknown.length) throw new ToolError(`Unknown filter(s) ${unknown.join(", ")}. Call set_filters first.`);
      const result = await validateWidget(widget, canvas.filterValues);
      const out = ops.addWidget(canvas, widget, "agent");
      canvas = out.canvas;
      commit(ctx, canvas);
      ctx.emit({ type: "CUSTOM", name: "widget_changed", value: { widgetId: out.widget.id, action: "added" } });
      const sample = result ? `\nSample:\n${formatRows(result.columns, result.rows, 5)}` : "";
      return { content: `Added ${out.widget.id}.${sample}`, summary: `Added “${widget.title}”` };
    },
  }),

  update_widget: def({
    description:
      "Change an existing widget. Pass only the fields that change (e.g. {\"chartType\":\"line\"} or {\"query\":\"...\"}); they are merged into the current spec and validated. Position is kept.",
    input: z.object({
      id: z.string(),
      patch: z
        .record(z.string(), z.unknown())
        .describe("Partial widget spec: any of title, description, size, type, source, query, chartType, x, y, stacked, valueField, compareField, format, columns, markdown, url, caption"),
    }),
    async run({ id, patch }, ctx) {
      guardMode(ctx);
      guardFocus(ctx, id);
      const canvas = loadCanvas(ctx);
      const out = ops.updateWidget(canvas, id, patch);
      const { id: _i, version: _v, createdBy: _c, ...spec } = out.widget;
      await validateWidget(spec as WidgetSpec, canvas.filterValues);
      commit(ctx, out.canvas);
      ctx.emit({ type: "CUSTOM", name: "widget_changed", value: { widgetId: id, action: "updated" } });
      return { content: `Updated ${id} (version ${out.widget.version}).`, summary: `Edited “${out.widget.title}”` };
    },
  }),

  remove_widget: def({
    description: "Remove a widget. Only when the person asked for it.",
    input: z.object({ id: z.string() }),
    async run({ id }, ctx) {
      guardMode(ctx);
      guardFocus(ctx, id);
      const canvas = loadCanvas(ctx);
      const title = canvas.widgets.find((w) => w.id === id)?.title ?? id;
      commit(ctx, ops.removeWidget(canvas, id));
      ctx.emit({ type: "CUSTOM", name: "widget_changed", value: { widgetId: id, action: "removed" } });
      return { content: `Removed ${id}.`, summary: `Removed “${title}”` };
    },
  }),

  set_filters: def({
    description:
      "Replace the canvas filter bar. Each filter becomes {{id}} in widget SQL. For select filters give optionsQuery (one column of distinct values) or static options.",
    input: z.object({ filters: z.array(FilterSpec).max(8) }),
    async run({ filters }, ctx) {
      guardMode(ctx);
      for (const f of filters) {
        if (f.optionsQuery) {
          if (!f.source) throw new ToolError(`Filter ${f.id} has optionsQuery but no source`);
          await runQuery(f.source, f.optionsQuery, {}, 5);
        }
      }
      const canvas = loadCanvas(ctx);
      const kept = new Set(filters.map((f) => f.id));
      const broken = canvas.widgets
        .filter(isDataWidget)
        .filter((w) => referencedFilters(w.query).some((f) => !kept.has(f)))
        .map((w) => w.id);
      if (broken.length) {
        throw new ToolError(`Widgets ${broken.join(", ")} use filters you are removing. Update them first.`);
      }
      commit(ctx, ops.setFilters(canvas, filters));
      return { content: `Filters set: ${filters.map((f) => f.id).join(", ") || "none"}.`, summary: "Updated filters" };
    },
  }),

  set_canvas_title: def({
    description: "Rename the canvas.",
    input: z.object({ title: z.string().min(1).max(120) }),
    async run({ title }, ctx) {
      commit(ctx, ops.setTitle(loadCanvas(ctx), title));
      return { content: "Renamed.", summary: `Renamed canvas to “${title}”` };
    },
  }),

  propose_plan: def({
    description:
      "In plan mode, propose the widgets you will build and why. The person sees it as a card and approves or edits it. After calling this, stop.",
    input: z.object({
      goal: z.string().describe("The question the canvas answers, in one line"),
      steps: z
        .array(
          z.object({
            title: z.string(),
            widgetType: z.enum(["kpi", "chart", "table", "text", "image"]),
            rationale: z.string().describe("Why this widget, in one line"),
          }),
        )
        .min(1)
        .max(12),
    }),
    async run({ goal, steps }, ctx) {
      const canvas = loadCanvas(ctx);
      const plan = { goal, steps, status: "proposed" as const };
      saveCanvas({ ...canvas, plan });
      ctx.emit({ type: "CUSTOM", name: "plan_proposed", value: plan });
      return {
        content: "The plan is shown to the person. End your turn now with one short sentence; wait for approval.",
        summary: `Proposed a ${steps.length}-step plan`,
        endTurn: true,
      };
    },
  }),
} satisfies Record<string, ToolDef<z.ZodType>>;

export type ToolName = keyof typeof TOOLS;

function jsonSchema(schema: z.ZodType): Anthropic.Tool.InputSchema {
  const { $schema: _s, ...rest } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<
    string,
    unknown
  >;
  return rest as Anthropic.Tool.InputSchema;
}

/** Built once: identical bytes every request keeps the prompt cache warm. */
export const BUILTIN_TOOL_DEFS: Anthropic.Tool[] = Object.entries(TOOLS).map(([name, t]) => ({
  name,
  description: t.description,
  input_schema: jsonSchema(t.input),
  eager_input_streaming: true,
}));

// Tools read, change and save the canvas. Run them one at a time per canvas so
// engines that execute tool calls in parallel (e.g. LangGraph) cannot lose writes.
const g = globalThis as unknown as { __oacLocks?: Map<string, Promise<unknown>> };
const locks = (g.__oacLocks ??= new Map());

function withCanvasLock<T>(canvasId: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(canvasId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const settled = next.catch(() => {});
  locks.set(canvasId, settled);
  void settled.then(() => locks.get(canvasId) === settled && locks.delete(canvasId));
  return next;
}

export function runBuiltinTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  return withCanvasLock(ctx.canvasId, () => runTool(name, rawInput, ctx));
}

async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = TOOLS[name as ToolName] as ToolDef<z.ZodType> | undefined;
  if (!tool) return { content: `Unknown tool ${name}`, isError: true, summary: `Unknown tool ${name}` };
  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return {
      content: `Invalid input for ${name}: ${z.prettifyError(parsed.error)}`,
      isError: true,
      summary: `Invalid input for ${name}`,
    };
  }
  try {
    return await tool.run(parsed.data, ctx);
  } catch (e) {
    const msg = (e as Error).message;
    return { content: msg, isError: true, summary: msg.slice(0, 140) };
  }
}

export type { Widget };
