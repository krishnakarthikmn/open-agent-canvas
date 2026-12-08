/**
 * Declarative widget schema (generative UI "level 2", fixed schema).
 *
 * The agent never writes UI code. It emits small JSON specs that validate
 * against these schemas, and the frontend owns rendering. That keeps output
 * safe, consistent and easy to edit piece by piece.
 *
 * Layout (x/y/w/h) is deliberately NOT part of a widget spec. The agent picks
 * a coarse `size`; the canvas owns placement. This is the main defence against
 * layout drift: an agent edit can never move what the user arranged.
 */
import { z } from "zod";

export const WidgetSize = z
  .enum(["s", "m", "l", "xl"])
  .describe("s = quarter width, m = half, l = three quarters, xl = full width");

const Base = z.object({
  title: z.string().min(1).max(120),
  description: z
    .string()
    .max(400)
    .optional()
    .describe("One line shown under the title: what this shows and why it matters"),
  size: WidgetSize.default("m"),
});

const DataBacked = Base.extend({
  source: z.string().describe("Data source id from list_sources"),
  query: z
    .string()
    .min(1)
    .describe(
      "A single read-only SQL SELECT. Reference canvas filters as {{filter_id}}, e.g. WHERE ({{region}} IS NULL OR region = {{region}})",
    ),
});

export const KpiSpec = DataBacked.extend({
  type: z.literal("kpi"),
  valueField: z.string().describe("Column holding the headline number (first row is used)"),
  compareField: z
    .string()
    .optional()
    .describe("Optional column with the comparison value, e.g. last period"),
  format: z.enum(["number", "currency", "percent"]).default("number"),
});

export const ChartSpec = DataBacked.extend({
  type: z.literal("chart"),
  chartType: z.enum(["bar", "line", "area", "pie", "scatter"]),
  x: z.string().describe("Column for the x axis (or the slice label for pie)"),
  y: z.array(z.string()).min(1).describe("One or more numeric columns to plot"),
  stacked: z.boolean().default(false),
});

export const TableSpec = DataBacked.extend({
  type: z.literal("table"),
  columns: z.array(z.string()).optional().describe("Subset/order of columns to show"),
});

export const TextSpec = Base.extend({
  type: z.literal("text"),
  markdown: z.string().max(8000).describe("Insight or commentary, in Markdown"),
});

export const ImageSpec = Base.extend({
  type: z.literal("image"),
  url: z.string().describe("An uploaded image URL (/api/uploads/...) or https URL"),
  caption: z.string().max(400).optional(),
});

export const WidgetSpec = z.discriminatedUnion("type", [
  KpiSpec,
  ChartSpec,
  TableSpec,
  TextSpec,
  ImageSpec,
]);
export type WidgetSpec = z.infer<typeof WidgetSpec>;
export type WidgetType = WidgetSpec["type"];

export type Widget = WidgetSpec & {
  id: string;
  /** Incremented on each edit, so the UI can show "edited" and undo per widget. */
  version: number;
  createdBy: "agent" | "user";
};

export type DataWidget = Extract<Widget, { type: "kpi" | "chart" | "table" }>;
export const isDataWidget = (w: Widget): w is DataWidget =>
  w.type === "kpi" || w.type === "chart" || w.type === "table";

export const FilterSpec = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,40}$/)
    .describe("Identifier used in queries as {{id}}"),
  label: z.string().min(1).max(60),
  kind: z.enum(["select", "text", "date"]).default("select"),
  source: z.string().optional().describe("Data source for optionsQuery"),
  optionsQuery: z
    .string()
    .optional()
    .describe("SELECT returning one column of distinct option values (select filters)"),
  options: z.array(z.string()).optional().describe("Static options, if no optionsQuery"),
  defaultValue: z.string().nullable().optional(),
});
export type FilterSpec = z.infer<typeof FilterSpec>;

export interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlanStep {
  title: string;
  widgetType: WidgetType;
  rationale: string;
}

export interface Plan {
  goal: string;
  steps: PlanStep[];
  status: "proposed" | "approved" | "built";
}

/** What the agent is allowed to change, snapshotted for undo. */
export interface CanvasContent {
  title: string;
  widgets: Widget[];
  layout: LayoutItem[];
  filters: FilterSpec[];
}

export interface Canvas extends CanvasContent {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Current filter selections; null = "All". */
  filterValues: Record<string, string | null>;
  plan?: Plan;
  /** Undo stack (most recent last). */
  history: { at: string; label: string; content: CanvasContent }[];
}

export const GRID_COLS = 12;
export const SIZE_TO_GRID: Record<z.infer<typeof WidgetSize>, { w: number; h: number }> = {
  s: { w: 3, h: 3 },
  m: { w: 6, h: 5 },
  l: { w: 9, h: 6 },
  xl: { w: 12, h: 6 },
};
