export const PALETTE = ["#4f46e5", "#0ea5e9", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#64748b", "#ec4899"];

export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

export function formatValue(v: unknown, format: "number" | "currency" | "percent" = "number"): string {
  const n = toNumber(v);
  if (n === null) return v === null || v === undefined ? "–" : String(v);
  if (format === "percent") return `${(Math.abs(n) <= 1 ? n * 100 : n).toFixed(1)}%`;
  const abs = Math.abs(n);
  const compact =
    abs >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : abs >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : abs >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return format === "currency" ? `$${compact}` : compact;
}
