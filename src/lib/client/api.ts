"use client";
import type { Canvas } from "../canvas/schema";
import type { TranscriptItem } from "../transcript";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body instanceof FormData ? init.headers : { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  getCanvas: (id: string) => req<{ canvas: Canvas; transcript: TranscriptItem[] }>(`/api/canvases/${id}`),
  patchCanvas: (id: string, patch: Record<string, unknown>) =>
    req<{ canvas: Canvas }>(`/api/canvases/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  widgetData: (id: string, widgetId: string) =>
    req<{ columns: string[]; rows: Record<string, unknown>[]; truncated: boolean; ms: number }>(
      `/api/canvases/${id}/data`,
      { method: "POST", body: JSON.stringify({ widgetId }) },
    ),
  filterOptions: (id: string, filterId: string) =>
    req<{ options: string[] }>(`/api/canvases/${id}/data`, { method: "POST", body: JSON.stringify({ filterId }) }),
  upload: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<
      | { kind: "image"; name: string; url: string }
      | { kind: "table"; source: string; table: string; rows: number; columns: string[] }
    >("/api/uploads", { method: "POST", body: fd });
  },
  req,
};
