"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import type { ChatItem, SendOptions } from "@/lib/client/useAgent";
import type { Plan, Widget } from "@/lib/canvas/schema";
import { Markdown } from "./Markdown";

const TOOL_LABELS: Record<string, string> = {
  list_sources: "Checking data sources",
  describe_source: "Reading schema",
  run_sql: "Running a query",
  add_widget: "Adding a widget",
  update_widget: "Editing a widget",
  remove_widget: "Removing a widget",
  set_filters: "Setting filters",
  set_canvas_title: "Renaming canvas",
  propose_plan: "Drafting a plan",
};

const SUGGESTIONS = [
  "Which marketing channels drive the most won revenue per dollar spent?",
  "Build a pipeline dashboard by segment and region, with filters",
  "Which customer accounts show declining product usage?",
];

interface Props {
  items: ChatItem[];
  running: boolean;
  thinking: string;
  focused?: Widget;
  onClearFocus: () => void;
  onSend: (text: string, opts: Omit<SendOptions, "focusWidgetId">) => void;
  onStop: () => void;
  onPlan: (plan: Plan, action: "approve" | "dismiss") => void;
  onTableUploaded: (msg: string) => void;
}

export function ChatPanel(p: Props) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"build" | "plan">("build");
  const [images, setImages] = useState<{ name: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [p.items, p.thinking]);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setUploadError(null);
    try {
      for (const f of Array.from(files)) {
        const r = await api.upload(f);
        if (r.kind === "image") setImages((xs) => [...xs, { name: r.name, url: r.url }].slice(-5));
        else p.onTableUploaded(`I uploaded ${f.name}. It is now table \`${r.table}\` in the \`uploads\` source (${r.rows} rows). Give me a quick read of what's in it.`);
      }
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function submit(t = text) {
    if (!t.trim() || p.running) return;
    p.onSend(t.trim(), { mode, images });
    setText("");
    setImages([]);
  }

  return (
    <aside className="flex h-full w-[420px] shrink-0 flex-col border-l border-slate-200 bg-white">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {p.items.length === 0 && (
          <div className="space-y-2 pt-6">
            <div className="text-sm font-medium text-slate-700">Ask a question about your data</div>
            <div className="text-xs text-slate-500">
              The agent explores your sources, answers in chat, and builds widgets on the canvas. Hover a widget and press ✦ to edit just that one.
            </div>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => submit(s)}
                className="block w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:border-indigo-300 hover:bg-indigo-50"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {p.items.map((it, i) => (
          <ChatRow key={i} item={it} onPlan={p.onPlan} running={p.running} />
        ))}
        {p.running && (
          <div className="text-xs italic text-slate-400">{p.thinking ? `Thinking: …${p.thinking.slice(-160)}` : "Working…"}</div>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-slate-200 p-3">
        {p.focused && (
          <div className="mb-2 flex items-center gap-2 rounded-md bg-indigo-50 px-2 py-1 text-xs text-indigo-700">
            <span>✦ Editing “{p.focused.title}” only</span>
            <button onClick={p.onClearFocus} className="ml-auto hover:underline">
              clear
            </button>
          </div>
        )}
        {images.length > 0 && (
          <div className="mb-2 flex gap-2">
            {images.map((im) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={im.name} src={im.url} alt="" className="h-12 w-12 rounded-md border border-slate-200 object-cover" />
            ))}
          </div>
        )}
        {uploadError && <div className="mb-2 text-xs text-rose-600">{uploadError}</div>}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={3}
          placeholder={p.focused ? "What should change in this widget?" : "Ask, or describe the canvas you want…"}
          className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
        />
        <div className="mt-2 flex items-center gap-2">
          <input ref={fileRef} type="file" accept="image/*,.csv,text/csv" multiple hidden onChange={(e) => onFiles(e.target.files)} />
          <button
            onClick={() => fileRef.current?.click()}
            title="Attach an image or upload a CSV"
            className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
          >
            {uploading ? "…" : "＋"}
          </button>
          <div className="flex rounded-md border border-slate-200 p-0.5 text-xs" title="Plan first: the agent proposes widgets and waits for your approval">
            {(["build", "plan"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded px-2 py-0.5 ${mode === m ? "bg-slate-800 text-white" : "text-slate-500"}`}
              >
                {m === "build" ? "Build" : "Plan first"}
              </button>
            ))}
          </div>
          <div className="ml-auto">
            {p.running ? (
              <button onClick={p.onStop} className="rounded-md border border-slate-300 px-3 py-1 text-sm">
                Stop
              </button>
            ) : (
              <button
                onClick={() => submit()}
                disabled={!text.trim()}
                className="rounded-md bg-indigo-600 px-3 py-1 text-sm font-medium text-white disabled:opacity-40"
              >
                Send
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}

function ChatRow({ item, onPlan, running }: { item: ChatItem; onPlan: Props["onPlan"]; running: boolean }) {
  if (item.kind === "user") {
    return (
      <div className="ml-8 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800">
        {item.images.length > 0 && (
          <div className="mb-1 flex gap-1">
            {item.images.map((u) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={u} src={u} alt="" className="h-10 w-10 rounded object-cover" />
            ))}
          </div>
        )}
        <div className="whitespace-pre-wrap">{item.text}</div>
      </div>
    );
  }
  if (item.kind === "assistant") return item.text ? <Markdown text={item.text} className="text-sm text-slate-800" /> : null;
  if (item.kind === "error") return <div className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{item.text}</div>;
  if (item.kind === "tool") {
    const label = item.name.startsWith("mcp__") ? `Using ${item.name.split("__")[1]}` : (TOOL_LABELS[item.name] ?? item.name);
    return (
      <div className={`flex items-center gap-2 text-xs ${item.isError ? "text-amber-700" : "text-slate-500"}`}>
        <span>{!item.done ? "◌" : item.isError ? "!" : "✓"}</span>
        <span className="truncate">{item.summary && item.done ? item.summary : label}</span>
      </div>
    );
  }
  return <PlanCard plan={item.plan} onPlan={onPlan} running={running} />;
}

function PlanCard({ plan, onPlan, running }: { plan: Plan; onPlan: Props["onPlan"]; running: boolean }) {
  const [state, setState] = useState<"open" | "approved" | "dismissed">("open");
  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-sm">
      <div className="font-medium text-slate-800">Plan: {plan.goal}</div>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-700">
        {plan.steps.map((s, i) => (
          <li key={i}>
            <span className="font-medium">{s.title}</span> <span className="text-xs text-slate-500">({s.widgetType})</span>
            <div className="text-xs text-slate-500">{s.rationale}</div>
          </li>
        ))}
      </ol>
      {state === "open" ? (
        <div className="mt-3 flex gap-2">
          <button
            disabled={running}
            onClick={() => {
              setState("approved");
              onPlan(plan, "approve");
            }}
            className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
          >
            Approve and build
          </button>
          <button
            onClick={() => {
              setState("dismissed");
              onPlan(plan, "dismiss");
            }}
            className="rounded-md px-3 py-1 text-xs text-slate-600 hover:bg-white"
          >
            Dismiss
          </button>
          <span className="self-center text-xs text-slate-400">or reply with changes</span>
        </div>
      ) : (
        <div className="mt-2 text-xs text-slate-500">{state === "approved" ? "Approved" : "Dismissed"}</div>
      )}
    </div>
  );
}
