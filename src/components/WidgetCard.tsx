"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { isDataWidget, type Widget } from "@/lib/canvas/schema";
import { ChartView, Data, ImageView, KpiView, TableView, TextView } from "./widgets/Widgets";

interface Props {
  canvasId: string;
  widget: Widget;
  filterKey: string;
  focused: boolean;
  flash: boolean;
  onFocus: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

/**
 * One widget on the canvas. The header is the drag handle; the buttons are
 * the "point at it" interactions: ask the agent about this widget, edit its
 * spec by hand, or remove it.
 */
export function WidgetCard({ canvasId, widget, filterKey, focused, flash, onFocus, onEdit, onRemove }: Props) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!isDataWidget(widget)) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .widgetData(canvasId, widget.id)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // Re-run when the spec version, filters, or a manual refresh changes.
  }, [canvasId, widget, widget.version, filterKey, nonce]);

  let body: React.ReactNode = null;
  if (error) body = <div className="text-xs text-rose-600">{error}</div>;
  else if (isDataWidget(widget) && !data) body = <div className="h-full animate-pulse rounded-md bg-slate-100" />;
  else if (widget.type === "kpi") body = <KpiView w={widget} data={data!} />;
  else if (widget.type === "chart") body = <ChartView w={widget} data={data!} />;
  else if (widget.type === "table") body = <TableView w={widget} data={data!} />;
  else if (widget.type === "text") body = <TextView w={widget} />;
  else if (widget.type === "image") body = <ImageView w={widget} />;

  return (
    <div
      className={`group flex h-full flex-col rounded-xl border bg-white shadow-sm transition ${
        focused ? "border-indigo-500 ring-2 ring-indigo-200" : "border-slate-200"
      } ${flash ? "widget-flash" : ""}`}
    >
      <div className="drag-handle flex cursor-grab items-start gap-2 px-3 pt-2.5 active:cursor-grabbing">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-slate-800">{widget.title}</div>
          {widget.description && <div className="truncate text-xs text-slate-500">{widget.description}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
          <IconButton title="Ask the agent about this widget" onClick={onFocus} active={focused}>
            ✦
          </IconButton>
          {isDataWidget(widget) && (
            <IconButton title="Refresh" onClick={() => setNonce((n) => n + 1)}>
              {loading ? "…" : "↻"}
            </IconButton>
          )}
          <IconButton title="Edit spec" onClick={onEdit}>
            ✎
          </IconButton>
          <IconButton title="Remove" onClick={onRemove}>
            ×
          </IconButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 px-3 pb-3 pt-2">{body}</div>
    </div>
  );
}

function IconButton(props: { title: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={props.title}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        props.onClick();
      }}
      className={`grid h-6 w-6 place-items-center rounded-md text-sm ${
        props.active ? "bg-indigo-600 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
      }`}
    >
      {props.children}
    </button>
  );
}
