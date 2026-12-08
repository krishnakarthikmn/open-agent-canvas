"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import type { FilterSpec } from "@/lib/canvas/schema";

export function FilterBar({
  canvasId,
  filters,
  values,
  onChange,
}: {
  canvasId: string;
  filters: FilterSpec[];
  values: Record<string, string | null>;
  onChange: (id: string, value: string | null) => void;
}) {
  if (!filters.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
      {filters.map((f) => (
        <FilterControl key={f.id} canvasId={canvasId} filter={f} value={values[f.id] ?? null} onChange={(v) => onChange(f.id, v)} />
      ))}
    </div>
  );
}

function FilterControl({
  canvasId,
  filter,
  value,
  onChange,
}: {
  canvasId: string;
  filter: FilterSpec;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  const [options, setOptions] = useState<string[]>(filter.options ?? []);
  useEffect(() => {
    if (filter.kind !== "select") return;
    api.filterOptions(canvasId, filter.id).then((r) => setOptions(r.options)).catch(() => {});
  }, [canvasId, filter]);

  const cls = "rounded-md border border-slate-200 bg-white px-2 py-1 text-sm";
  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-500">
      {filter.label}
      {filter.kind === "select" ? (
        <select className={cls} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">All</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={filter.kind === "date" ? "date" : "text"}
          className={cls}
          defaultValue={value ?? ""}
          onBlur={(e) => onChange(e.target.value || null)}
          onKeyDown={(e) => e.key === "Enter" && onChange((e.target as HTMLInputElement).value || null)}
        />
      )}
    </label>
  );
}
