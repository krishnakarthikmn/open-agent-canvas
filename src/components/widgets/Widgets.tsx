"use client";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Widget } from "@/lib/canvas/schema";
import { Markdown } from "../Markdown";
import { PALETTE, formatValue, toNumber } from "./format";

export interface Data {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
}

type Of<T extends Widget["type"]> = Extract<Widget, { type: T }>;

export function KpiView({ w, data }: { w: Of<"kpi">; data: Data }) {
  const row = data.rows[0] ?? {};
  const value = toNumber(row[w.valueField]);
  const compare = w.compareField ? toNumber(row[w.compareField]) : null;
  const delta = value !== null && compare ? (value - compare) / Math.abs(compare) : null;
  return (
    <div className="flex h-full flex-col justify-center">
      <div className="text-3xl font-semibold tracking-tight text-slate-900">{formatValue(row[w.valueField], w.format)}</div>
      {delta !== null && (
        <div className={`mt-1 text-sm font-medium ${delta >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
          {delta >= 0 ? "▲" : "▼"} {(Math.abs(delta) * 100).toFixed(1)}%
          <span className="ml-1 font-normal text-slate-500">vs {formatValue(compare, w.format)}</span>
        </div>
      )}
    </div>
  );
}

const shortLabel = (v: unknown) => {
  const s = String(v ?? "");
  return s.length > 12 ? `${s.slice(0, 11)}…` : s;
};

export function ChartView({ w, data }: { w: Of<"chart">; data: Data }) {
  const rows = data.rows.map((r) => {
    const o: Record<string, unknown> = { [w.x]: r[w.x] };
    for (const y of w.y) o[y] = toNumber(r[y]);
    return o;
  });
  const axisProps = { tick: { fontSize: 11, fill: "#64748b" }, stroke: "#cbd5e1" };
  const yAxis = <YAxis {...axisProps} width={48} tickFormatter={(v) => formatValue(v)} />;
  const common = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
      <XAxis dataKey={w.x} {...axisProps} interval={rows.length <= 12 ? 0 : "preserveStartEnd"} tickFormatter={shortLabel} />
      {yAxis}
      <Tooltip formatter={(v) => formatValue(v)} />
      {w.y.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
    </>
  );
  const stackId = w.stacked ? "s" : undefined;

  let chart: React.ReactElement;
  if (w.chartType === "pie") {
    const y = w.y[0];
    chart = (
      <PieChart>
        <Pie data={rows} dataKey={y} nameKey={w.x} innerRadius="45%" outerRadius="80%" paddingAngle={1}>
          {rows.map((_, i) => (
            <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip formatter={(v) => formatValue(v)} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    );
  } else if (w.chartType === "line") {
    chart = (
      <LineChart data={rows}>
        {common}
        {w.y.map((y, i) => (
          <Line key={y} dataKey={y} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={false} type="monotone" connectNulls />
        ))}
      </LineChart>
    );
  } else if (w.chartType === "area") {
    chart = (
      <AreaChart data={rows}>
        {common}
        {w.y.map((y, i) => (
          <Area key={y} dataKey={y} stackId={stackId} stroke={PALETTE[i % PALETTE.length]} fill={PALETTE[i % PALETTE.length]} fillOpacity={0.2} type="monotone" />
        ))}
      </AreaChart>
    );
  } else if (w.chartType === "scatter") {
    chart = (
      <ScatterChart>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey={w.x} {...axisProps} type="number" name={w.x} />
        <YAxis dataKey={w.y[0]} {...axisProps} width={48} name={w.y[0]} />
        <Tooltip />
        <Scatter data={rows} fill={PALETTE[0]} />
      </ScatterChart>
    );
  } else {
    chart = (
      <BarChart data={rows}>
        {common}
        {w.y.map((y, i) => (
          <Bar key={y} dataKey={y} stackId={stackId} fill={PALETTE[i % PALETTE.length]} radius={[3, 3, 0, 0]} />
        ))}
      </BarChart>
    );
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      {chart}
    </ResponsiveContainer>
  );
}

export function TableView({ w, data }: { w: Of<"table">; data: Data }) {
  const cols = w.columns?.length ? w.columns : data.columns;
  return (
    <div className="h-full overflow-auto">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-white">
          <tr>
            {cols.map((c) => (
              <th key={c} className="border-b border-slate-200 px-2 py-1.5 font-medium text-slate-500">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={i} className="odd:bg-slate-50/60">
              {cols.map((c) => (
                <td key={c} className="px-2 py-1 text-slate-700">
                  {typeof r[c] === "number" ? formatValue(r[c]) : String(r[c] ?? "–")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {data.truncated && <div className="p-2 text-xs text-slate-400">Showing the first {data.rows.length} rows.</div>}
    </div>
  );
}

export function TextView({ w }: { w: Of<"text"> }) {
  return <Markdown text={w.markdown} className="h-full overflow-auto text-sm text-slate-700" />;
}

export function ImageView({ w }: { w: Of<"image"> }) {
  return (
    <figure className="flex h-full flex-col">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={w.url} alt={w.caption ?? w.title} className="min-h-0 flex-1 rounded-md object-contain" />
      {w.caption && <figcaption className="mt-1 text-xs text-slate-500">{w.caption}</figcaption>}
    </figure>
  );
}
