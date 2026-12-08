"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { useAgent, type ChatItem } from "@/lib/client/useAgent";
import type { Canvas, LayoutItem, Plan } from "@/lib/canvas/schema";
import type { TranscriptItem } from "@/lib/transcript";
import { CanvasGrid } from "./CanvasGrid";
import { ChatPanel } from "./ChatPanel";
import { FilterBar } from "./FilterBar";
import { SpecEditor } from "./SpecEditor";

const fromTranscript = (t: TranscriptItem[]): ChatItem[] =>
  t.map((x, i) =>
    x.kind === "assistant"
      ? { kind: "assistant", id: `h${i}`, text: x.text }
      : x.kind === "tool"
        ? { kind: "tool", id: `h${i}`, name: x.name, summary: x.summary, isError: x.isError, done: true }
        : x,
  );

export function Workspace({ id }: { id: string }) {
  const [canvas, setCanvas] = useState<Canvas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string>();
  const [editId, setEditId] = useState<string>();
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [dragOver, setDragOver] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);

  const onWidgetChanged = useCallback((wid: string) => {
    setFlash((s) => new Set(s).add(wid));
    setTimeout(() => setFlash((s) => {
      const n = new Set(s);
      n.delete(wid);
      return n;
    }), 1600);
  }, []);
  const agent = useAgent(id, setCanvas, onWidgetChanged);
  const { setItems } = agent;

  useEffect(() => {
    api
      .getCanvas(id)
      .then((r) => {
        setCanvas(r.canvas);
        const items = fromTranscript(r.transcript);
        // A plan still waiting for approval survives a reload.
        if (r.canvas.plan?.status === "proposed") items.push({ kind: "plan", plan: r.canvas.plan });
        setItems(items);
      })
      .catch((e) => setError(e.message));
  }, [id, setItems]);

  const patch = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await api.patchCanvas(id, body);
      setCanvas(r.canvas);
      return r.canvas;
    },
    [id],
  );
  const safely = (p: Promise<unknown>) => p.catch((e) => setError((e as Error).message));

  async function addImage(file: File) {
    const r = await api.upload(file);
    if (r.kind !== "image") throw new Error("Not an image");
    await patch({ addWidget: { type: "image", title: file.name.replace(/\.[^.]+$/, ""), url: r.url, size: "m" } });
  }

  if (error && !canvas) return <div className="p-8 text-sm text-rose-600">{error}</div>;
  if (!canvas) return <div className="p-8 text-sm text-slate-400">Loading…</div>;
  const focused = canvas.widgets.find((w) => w.id === focusId);
  const editing = canvas.widgets.find((w) => w.id === editId);

  return (
    <div className="flex h-screen">
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
          <Link href="/" className="text-sm text-slate-400 hover:text-slate-700">
            ←
          </Link>
          <input
            key={canvas.title}
            defaultValue={canvas.title}
            onBlur={(e) => e.target.value.trim() && e.target.value !== canvas.title && safely(patch({ title: e.target.value.trim() }))}
            className="min-w-0 flex-1 bg-transparent text-base font-semibold outline-none"
          />
          {error && (
            <button onClick={() => setError(null)} className="max-w-xs truncate text-xs text-rose-600" title={error}>
              {error} ×
            </button>
          )}
          <button
            onClick={() => safely(patch({ addWidget: { type: "text", title: "Note", markdown: "Write a note…", size: "m" } }))}
            className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"
          >
            + Note
          </button>
          <button onClick={() => imageInput.current?.click()} className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-slate-100">
            + Image
          </button>
          <input
            ref={imageInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => e.target.files?.[0] && safely(addImage(e.target.files[0]))}
          />
          <button
            disabled={!canvas.history.length || agent.running}
            onClick={() => safely(patch({ undo: true }))}
            title={canvas.history.at(-1)?.label ? `Undo: ${canvas.history.at(-1)!.label}` : "Nothing to undo"}
            className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-30"
          >
            ↶ Undo
          </button>
          <Link href="/settings" className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-slate-100">
            Settings
          </Link>
        </header>
        <FilterBar
          canvasId={canvas.id}
          filters={canvas.filters}
          values={canvas.filterValues}
          onChange={(fid, v) => safely(patch({ filterValues: { [fid]: v } }))}
        />
        <div
          className={`min-h-0 flex-1 overflow-auto p-2 ${dragOver ? "bg-indigo-50" : ""}`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            for (const f of Array.from(e.dataTransfer.files)) if (f.type.startsWith("image/")) safely(addImage(f));
          }}
        >
          {canvas.widgets.length === 0 ? (
            <div className="grid h-full place-items-center text-center text-sm text-slate-400">
              <div>
                <div className="text-base text-slate-500">Empty canvas</div>
                <div className="mt-1">Ask the agent for a dashboard, or drop an image here.</div>
              </div>
            </div>
          ) : (
            <CanvasGrid
              canvas={canvas}
              focusedId={focusId}
              flashIds={flash}
              onLayout={(layout: LayoutItem[]) => safely(patch({ layout }))}
              onFocus={(wid) => setFocusId((cur) => (cur === wid ? undefined : wid))}
              onEdit={setEditId}
              onRemove={(wid) => {
                if (focusId === wid) setFocusId(undefined);
                safely(patch({ removeWidget: wid }));
              }}
            />
          )}
        </div>
      </main>

      <ChatPanel
        items={agent.items}
        running={agent.running}
        thinking={agent.thinking}
        focused={focused}
        onClearFocus={() => setFocusId(undefined)}
        onSend={(text, opts) => agent.send(text, { ...opts, focusWidgetId: focused?.id })}
        onStop={agent.stop}
        onPlan={async (_plan: Plan, action) => {
          await safely(patch({ plan: action }));
          if (action === "approve") agent.send("Approved. Build the plan.", { mode: "build" });
        }}
        onTableUploaded={(msg) => agent.send(msg, { mode: "build" })}
      />

      {editing && (
        <SpecEditor
          widget={editing}
          onClose={() => setEditId(undefined)}
          onSave={async (spec) => {
            await patch({ updateWidget: { id: editing.id, patch: spec } });
          }}
        />
      )}
    </div>
  );
}
