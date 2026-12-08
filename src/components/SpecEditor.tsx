"use client";
import { useState } from "react";
import type { Widget } from "@/lib/canvas/schema";

/** Hand-edit a widget's JSON spec (query, chart type, fields). Validated server-side. */
export function SpecEditor({
  widget,
  onSave,
  onClose,
}: {
  widget: Widget;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}) {
  const { id: _id, version: _v, createdBy: _c, ...spec } = widget;
  const [text, setText] = useState(JSON.stringify(spec, null, 2));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(JSON.parse(text));
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-6" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium">Edit “{widget.title}”</div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          className="min-h-[360px] flex-1 resize-none p-4 font-mono text-xs outline-none"
        />
        {error && <div className="px-4 pb-2 text-xs text-rose-600">{error}</div>}
        <div className="flex justify-end gap-2 border-t border-slate-200 px-4 py-3">
          <button onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
